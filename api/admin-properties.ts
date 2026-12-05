import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
const supabaseServiceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
const activeKey = supabaseServiceKey || supabaseAnonKey;
const supabase = supabaseUrl && activeKey ? createClient(supabaseUrl, activeKey) : null;

function isRlsErr(err: any): boolean {
  const msg = String(err?.message || '');
  return err?.code === '42501' || /row-level security/i.test(msg);
}

function formatErr(err: any): string {
  const msg = String(err?.message || err || 'Lỗi không xác định');
  if (isRlsErr(err)) {
    return 'Bảng properties_hometea trên Supabase đang bị chặn bởi RLS (Row Level Security). Hãy chạy SQL mở quyền trong supabase-schema.sql hoặc thêm SUPABASE_SERVICE_ROLE_KEY.';
  }
  return msg;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const cookieHeader = req.headers.cookie || '';
  const authHeader = String(req.headers['x-admin-auth'] || '');
  const isAdmin = cookieHeader.includes('admin_logged_in=true') || authHeader === 'true';
  if (!isAdmin) {
    return res.status(401).json({ success: false, error: 'Chưa xác thực quyền quản trị viên.' });
  }

  if (!supabase) {
    console.error(`[${req.method} /api/admin-properties] Missing Supabase config:`, {
      hasUrl: Boolean(supabaseUrl),
      hasServiceRoleKey: Boolean(supabaseServiceKey),
      hasAnonKey: Boolean(supabaseAnonKey)
    });
    return res.status(503).json({
      success: false,
      error: 'Chưa cấu hình SUPABASE_URL hoặc key Supabase trên máy chủ.'
    });
  }

  try {
    if (req.method === 'GET') {
      const { data, error } = await supabase
        .from('properties_hometea')
        .select('*')
        .order('id', { ascending: false })
        .limit(2000);

      if (error) {
        console.error('[GET /api/admin-properties] Supabase query failed:', {
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
          authMode: supabaseServiceKey ? 'service_role' : 'anon'
        });
        return res.status(isRlsErr(error) ? 403 : 500).json({
          success: false,
          code: isRlsErr(error) ? 'RLS_POLICY_ERROR' : error.code,
          error: formatErr(error),
          details: error.details,
          hint: error.hint
        });
      }

      return res.status(200).json({
        success: true,
        authMode: supabaseServiceKey ? 'service_role' : 'anon',
        count: Array.isArray(data) ? data.length : 0,
        data: data || []
      });
    }

    if (req.method === 'POST') {
      const payload = req.body?.payload || req.body;
      if (!payload || typeof payload !== 'object') {
        return res.status(400).json({ success: false, error: 'Thiếu dữ liệu tin đăng (payload).' });
      }
      const { data, error } = await supabase
        .from('properties_hometea')
        .insert([payload])
        .select('*')
        .single();

      if (error) {
        console.error('[POST /api/admin-properties] Supabase insert failed:', {
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
          authMode: supabaseServiceKey ? 'service_role' : 'anon'
        });
        return res.status(isRlsErr(error) ? 403 : 400).json({
          success: false,
          code: isRlsErr(error) ? 'RLS_POLICY_ERROR' : error.code,
          error: formatErr(error),
          rawMessage: error.message,
          details: error.details,
          hint: error.hint
        });
      }

      return res.status(201).json({
        success: true,
        authMode: supabaseServiceKey ? 'service_role' : 'anon',
        data
      });
    }

    if (req.method === 'PATCH' || req.method === 'PUT') {
      const id = req.body?.id ?? req.query?.id;
      const payload = req.body?.payload || req.body;
      if (!id) {
        return res.status(400).json({ success: false, error: 'Thiếu id tin cần cập nhật.' });
      }
      if (!payload || typeof payload !== 'object') {
        return res.status(400).json({ success: false, error: 'Thiếu dữ liệu cập nhật (payload).' });
      }
      const cleanPayload = { ...payload };
      delete cleanPayload.id;

      const { data, error } = await supabase
        .from('properties_hometea')
        .update(cleanPayload)
        .eq('id', id)
        .select('*');

      if (error) {
        console.error('[PATCH /api/admin-properties] Supabase update failed:', {
          id,
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
          authMode: supabaseServiceKey ? 'service_role' : 'anon'
        });
        return res.status(isRlsErr(error) ? 403 : 400).json({
          success: false,
          code: isRlsErr(error) ? 'RLS_POLICY_ERROR' : error.code,
          error: formatErr(error),
          rawMessage: error.message,
          details: error.details,
          hint: error.hint
        });
      }

      if (!Array.isArray(data) || data.length === 0) {
        console.error('[PATCH /api/admin-properties] Update returned 0 rows:', {
          id,
          authMode: supabaseServiceKey ? 'service_role' : 'anon'
        });
        return res.status(404).json({
          success: false,
          error: `Không thể cập nhật tin #${id} trên Supabase (không tìm thấy dòng hoặc bị chặn bởi RLS).`
        });
      }

      return res.status(200).json({
        success: true,
        authMode: supabaseServiceKey ? 'service_role' : 'anon',
        data: data[0]
      });
    }

    if (req.method === 'DELETE') {
      const id = req.body?.id ?? req.query?.id;
      if (!id) {
        return res.status(400).json({ success: false, error: 'Thiếu id tin cần xóa.' });
      }
      const { data, error } = await supabase
        .from('properties_hometea')
        .delete()
        .eq('id', id)
        .select('id');

      if (error) {
        console.error('[DELETE /api/admin-properties] Supabase delete failed:', {
          id,
          code: error.code,
          message: error.message,
          authMode: supabaseServiceKey ? 'service_role' : 'anon'
        });
        return res.status(isRlsErr(error) ? 403 : 400).json({
          success: false,
          code: isRlsErr(error) ? 'RLS_POLICY_ERROR' : error.code,
          error: formatErr(error),
          rawMessage: error.message
        });
      }

      if (!Array.isArray(data) || data.length === 0) {
        return res.status(404).json({
          success: false,
          error: `Không tìm thấy hoặc không có quyền xóa tin #${id} trên Supabase.`
        });
      }

      return res.status(200).json({
        success: true,
        deletedId: data[0]?.id ?? id
      });
    }

    return res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err: any) {
    console.error(`[${req.method} /api/admin-properties] Unexpected error:`, err);
    return res.status(500).json({
      success: false,
      error: err?.message || String(err)
    });
  }
}
