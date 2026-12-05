import type { VercelRequest, VercelResponse } from '@vercel/node';
import { v2 as cloudinary } from 'cloudinary';
import { createClient } from '@supabase/supabase-js';

interface SystemStatusData {
  cloudinary: {
    storageUsedBytes: number;
    creditsUsed: number;
    creditsLimit: number;
    error?: string;
  };
  supabase: {
    databaseSizeBytes: number;
    totalListings: number;
    error?: string;
  };
  checkedAt: string;
}

interface CacheState {
  data: SystemStatusData;
  timestamp: number;
}

let cachedStatus: CacheState | null = null;
const CACHE_DURATION_MS = 5 * 60 * 1000;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const action = String(req.query?.action || req.body?.action || '').trim().toLowerCase();

  switch (action) {
    case 'admin-login': {
      if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
      const { password } = req.body || {};
      const adminPassword = process.env.ADMIN_PASSWORD || '123456';
      if (password === adminPassword) {
        res.setHeader('Set-Cookie', 'admin_logged_in=true; Path=/; Max-Age=604800; SameSite=Lax');
        return res.json({ success: true, message: 'Xác thực thành công!' });
      }
      return res.status(401).json({ success: false, error: 'Sai mật khẩu!' });
    }

    case 'supabase-config': {
      const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
      const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
      const nguonnhapkUrl = (process.env.NGUONNHAPK_SUPABASE_URL || supabaseUrl).trim();
      const nguonnhapkAnonKey = (process.env.NGUONNHAPK_SUPABASE_ANON_KEY || supabaseAnonKey)
        .trim()
        .replace(/^d(sb_)/, '$1');
      const cloudinaryCloudName = (process.env.CLOUDINARY_CLOUD_NAME || process.env.VITE_CLOUDINARY_CLOUD_NAME || '').trim();
      const cloudinaryUploadPreset = (process.env.CLOUDINARY_UPLOAD_PRESET || process.env.VITE_CLOUDINARY_UPLOAD_PRESET || '').trim();

      return res.json({
        supabaseUrl,
        supabaseAnonKey,
        nguonnhapkUrl,
        nguonnhapkAnonKey,
        cloudinaryCloudName,
        cloudinaryUploadPreset,
        isConfigured: Boolean(supabaseUrl && supabaseAnonKey),
        isCloudinaryConfigured: Boolean(cloudinaryCloudName)
      });
    }

    case 'robots': {
      const robots = `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: https://thanhtrabds.vercel.app/sitemap.xml`;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.status(200).send(robots);
    }

    case 'system-status':
    case 'status': {
      const now = Date.now();
      if (cachedStatus && now - cachedStatus.timestamp < CACHE_DURATION_MS) {
        res.setHeader('X-Cache', 'HIT');
        return res.json(cachedStatus.data);
      }

      const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
      const apiKey = process.env.CLOUDINARY_API_KEY;
      const apiSecret = process.env.CLOUDINARY_API_SECRET;

      const cloudinaryData = {
        storageUsedBytes: 0,
        creditsUsed: 0,
        creditsLimit: 0,
        error: undefined as string | undefined
      };

      if (!cloudName || !apiKey || !apiSecret) {
        cloudinaryData.error = 'Chưa cấu hình CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY hoặc CLOUDINARY_API_SECRET';
      } else {
        try {
          cloudinary.config({
            cloud_name: cloudName,
            api_key: apiKey,
            api_secret: apiSecret
          });
          const usage = await cloudinary.api.usage();
          cloudinaryData.storageUsedBytes = usage.storage?.usage || 0;
          cloudinaryData.creditsUsed = usage.credits?.usage || 0;
          cloudinaryData.creditsLimit = usage.credits?.limit || 0;
        } catch (err: any) {
          console.error('Lỗi khi lấy thông tin Cloudinary usage:', err);
          cloudinaryData.error = `Lỗi Cloudinary: ${err.message || err}`;
        }
      }

      const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
      const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();

      const supabaseData = {
        databaseSizeBytes: 0,
        totalListings: 0,
        error: undefined as string | undefined
      };

      if (!supabaseUrl || !supabaseAnonKey) {
        supabaseData.error = 'Chưa cấu hình SUPABASE_URL hoặc SUPABASE_ANON_KEY mới trong biến môi trường';
      } else {
        try {
          const supabase = createClient(supabaseUrl, supabaseAnonKey);

          try {
            const { data: dbSize, error: dbSizeError } = await supabase.rpc('get_database_size');
            if (dbSizeError) {
              console.warn('Lỗi gọi RPC get_database_size:', dbSizeError);
              supabaseData.error = `Lỗi RPC: ${dbSizeError.message}`;
            } else if (typeof dbSize === 'number') {
              supabaseData.databaseSizeBytes = dbSize;
            } else {
              supabaseData.databaseSizeBytes = Number(dbSize) || 0;
            }
          } catch (rpcErr: any) {
            console.error('Lỗi thực thi RPC get_database_size:', rpcErr);
            supabaseData.error = `Không hỗ trợ RPC get_database_size: ${rpcErr.message || rpcErr}`;
          }

          try {
            const { count, error: countError } = await supabase
              .from('properties_hometea')
              .select('*', { count: 'exact', head: true });

            if (countError) {
              console.warn('Lỗi đếm bảng properties_hometea, thử properties:', countError);
              const { count: altCount, error: altCountError } = await supabase
                .from('properties')
                .select('*', { count: 'exact', head: true });

              if (altCountError) {
                const errMsg = `Lỗi đếm tin: ${altCountError.message}`;
                supabaseData.error = supabaseData.error ? `${supabaseData.error} | ${errMsg}` : errMsg;
              } else {
                supabaseData.totalListings = altCount || 0;
              }
            } else {
              supabaseData.totalListings = count || 0;
            }
          } catch (countErr: any) {
            console.error('Lỗi đếm bản ghi:', countErr);
            const errMsg = `Lỗi đếm tin: ${countErr.message || countErr}`;
            supabaseData.error = supabaseData.error ? `${supabaseData.error} | ${errMsg}` : errMsg;
          }
        } catch (err: any) {
          console.error('Lỗi khởi tạo hoặc truy vấn Supabase:', err);
          supabaseData.error = `Lỗi kết nối Supabase: ${err.message || err}`;
        }
      }

      const responseData: SystemStatusData = {
        cloudinary: cloudinaryData,
        supabase: supabaseData,
        checkedAt: new Date().toISOString()
      };

      cachedStatus = { data: responseData, timestamp: now };
      res.setHeader('X-Cache', 'MISS');
      return res.json(responseData);
    }

    default:
      return res.status(400).json({
        error: `Hành động hệ thống không hợp lệ (${action || 'trống'}). Hỗ trợ: admin-login, supabase-config, system-status, robots.`
      });
  }
}
