import { createClient } from '@supabase/supabase-js';
import PayOS from '@payos/node';

// Lấy credentials an toàn từ biến môi trường (Environment Variables trên Vercel)
const supabaseUrl = process.env.SUPABASE_URL || 'https://rttlqhjhgvgooqreqpmf.supabase.co';
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

if (!supabaseServiceKey) {
  console.warn('Cảnh báo: Thiếu SUPABASE_SERVICE_ROLE_KEY trong biến môi trường');
}

export const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey || 'dummy_key', {
  auth: {
    persistSession: false,
    autoRefreshToken: false
  }
});

// Khởi tạo PayOS Client từ Environment Variables
export const payOS = new PayOS(
  process.env.PAYOS_CLIENT_ID || '',
  process.env.PAYOS_API_KEY || '',
  process.env.PAYOS_CHECKSUM_KEY || ''
);

// Helper xác thực Token người dùng gửi lên từ Client
export async function authenticateUser(req) {
  const authHeader = req.headers['authorization'] || req.headers['Authorization'] || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();

  if (!token) {
    return { user: null, error: 'Thiếu Authorization Bearer token' };
  }

  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) {
    return { user: null, error: 'Token không hợp lệ hoặc đã hết hạn' };
  }

  return { user, error: null };
}
