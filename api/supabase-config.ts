import type { VercelRequest, VercelResponse } from '@vercel/node';

export default function handler(req: VercelRequest, res: VercelResponse) {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const nguonnhapkUrl = (process.env.NGUONNHAPK_SUPABASE_URL || supabaseUrl).trim();
  const nguonnhapkAnonKey = (process.env.NGUONNHAPK_SUPABASE_ANON_KEY || supabaseAnonKey)
    .trim()
    .replace(/^d(sb_)/, '$1');
  const cloudinaryCloudName = (process.env.CLOUDINARY_CLOUD_NAME || process.env.VITE_CLOUDINARY_CLOUD_NAME || '').trim();
  const cloudinaryUploadPreset = (process.env.CLOUDINARY_UPLOAD_PRESET || process.env.VITE_CLOUDINARY_UPLOAD_PRESET || '').trim();

  res.json({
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

