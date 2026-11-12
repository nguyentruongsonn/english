import { createClient } from '@supabase/supabase-js';
import { PayOS } from '@payos/node';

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

// Khởi tạo PayOS Client v2 chuẩn options object
let payosInstance = null;
export function getPayOS() {
  if (!payosInstance) {
    const clientId = process.env.PAYOS_CLIENT_ID || '';
    const apiKey = process.env.PAYOS_API_KEY || '';
    const checksumKey = process.env.PAYOS_CHECKSUM_KEY || '';
    if (!clientId || !apiKey || !checksumKey) {
      throw new Error('Thiếu cấu hình PAYOS_CLIENT_ID / PAYOS_API_KEY / PAYOS_CHECKSUM_KEY trên Vercel Environment Variables.');
    }
    payosInstance = new PayOS({ clientId, apiKey, checksumKey });
  }
  return payosInstance;
}

// Rate limiter nhẹ theo IP/user trong vùng nhớ Serverless instance
const rateBuckets = new Map();
export function checkRateLimit(key, maxRequests = 20, windowMs = 60_000) {
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: maxRequests - 1 };
  }
  if (entry.count >= maxRequests) {
    return { allowed: false, remaining: 0, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  entry.count++;
  return { allowed: true, remaining: maxRequests - entry.count };
}

export function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'] || '';
  return String(fwd).split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
}

// Kích hoạt VIP an toàn bằng Service Role sau khi xác thực thanh toán
export async function activateUserVip(userId, planType = 'lifetime_vip') {
  let vipExpiresAt = null; // Trọn đời
  if (planType === 'monthly_vip') {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    vipExpiresAt = d.toISOString();
  }

  return supabaseAdmin
    .from('profiles')
    .update({
      is_vip: true,
      vip_plan: planType,
      vip_expires_at: vipExpiresAt,
      updated_at: new Date().toISOString()
    })
    .eq('id', userId);
}

// Helper xác thực Token người dùng gửi lên từ Client
export async function authenticateUser(req) {
  const authHeader = req.headers['authorization'] || req.headers['Authorization'] || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();

  if (!token || token.length < 20) {
    return { user: null, error: 'Thiếu hoặc sai Authorization Bearer token' };
  }

  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) {
    return { user: null, error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn' };
  }

  return { user, error: null };
}
