import { supabaseAdmin, getPayOS, authenticateUser, checkRateLimit, getClientIp } from './_lib/config.js';

const ALLOWED_PLANS = new Set(['lifetime_vip', 'monthly_vip']);
const PROMO_REGEX = /^[A-Z0-9_-]{3,32}$/;

function buildQrImageUrl(paymentLinkRes, amount, description) {
  const rawQr = String(paymentLinkRes?.qrCode || '');
  if (rawQr.startsWith('http://') || rawQr.startsWith('https://') || rawQr.startsWith('data:image/')) {
    return rawQr;
  }
  if (paymentLinkRes?.bin && paymentLinkRes?.accountNumber) {
    const accName = paymentLinkRes.accountName ? `&accountName=${encodeURIComponent(paymentLinkRes.accountName)}` : '';
    const desc = encodeURIComponent(paymentLinkRes.description || description || '');
    return `https://img.vietqr.io/image/${paymentLinkRes.bin}-${paymentLinkRes.accountNumber}-compact2.png?amount=${amount}&addInfo=${desc}${accName}`;
  }
  if (rawQr) {
    return `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(rawQr)}`;
  }
  return '';
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method Not Allowed' });
  }

  const ip = getClientIp(req);
  const rl = checkRateLimit(`create-payment:${ip}`, 15, 60_000);
  if (!rl.allowed) {
    return res.status(429).json({ success: false, message: `Thao tác quá nhanh, vui lòng thử lại sau ${rl.retryAfterSec}s.` });
  }

  try {
    // 1. Xác thực người dùng nghiêm ngặt qua JWT Token
    const { user, error: authError } = await authenticateUser(req);
    if (authError || !user) {
      return res.status(401).json({ success: false, message: authError || 'Vui lòng đăng nhập' });
    }

    // 2. Kiểm tra hồ sơ hiện tại
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('is_vip, vip_plan')
      .eq('id', user.id)
      .single();

    if (profile?.is_vip) {
      return res.status(400).json({ success: false, message: 'Tài khoản của bạn đã nâng cấp gói VIP rồi!' });
    }

    const body = (req.body && typeof req.body === 'object') ? req.body : {};
    const plan_type = ALLOWED_PLANS.has(body.plan_type) ? body.plan_type : 'lifetime_vip';
    const rawPromo = typeof body.promo_code === 'string' ? body.promo_code.trim().toUpperCase() : '';

    let amount = plan_type === 'monthly_vip' ? 29000 : 99000;
    let description = plan_type === 'monthly_vip' ? 'Nang cap VIP 1 thang' : 'Nang cap VIP tron doi';

    let appliedPromo = null;
    if (rawPromo && PROMO_REGEX.test(rawPromo)) {
      const { data: promo } = await supabaseAdmin
        .from('promo_codes')
        .select('*')
        .eq('code', rawPromo)
        .eq('is_active', true)
        .single();

      const notExpired = !promo?.expires_at || new Date(promo.expires_at) >= new Date();
      if (promo && notExpired && promo.discount_percent > 0 && promo.discount_percent < 100 && promo.used_count < promo.max_uses) {
        appliedPromo = rawPromo;
        amount = Math.max(2000, Math.round(amount * (100 - promo.discount_percent) / 100));
        description = `${plan_type === 'monthly_vip' ? 'VIP 1T' : 'VIP VinhVien'} -${promo.discount_percent}%`;
      }
    }

    // Tạo mã đơn hàng số nguyên duy nhất hợp lệ với PayOS
    const orderCode = Number(String(Date.now()).slice(-7) + Math.floor(100 + Math.random() * 900));

    const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
    const protocol = req.headers['x-forwarded-proto'] || 'https';
    const baseUrl = `${protocol}://${host}`;

    // 3. Gọi PayOS v2 paymentRequests.create()
    const payOS = getPayOS();
    const cleanDesc = description.slice(0, 25);
    const paymentLinkData = {
      orderCode,
      amount,
      description: cleanDesc,
      returnUrl: `${baseUrl}/?payment_success=true&order_code=${orderCode}`,
      cancelUrl: `${baseUrl}/?payment_cancel=true`,
      buyerEmail: user.email || undefined
    };

    const paymentLinkRes = await payOS.paymentRequests.create(paymentLinkData);
    const qrImageUrl = buildQrImageUrl(paymentLinkRes, amount, cleanDesc);

    // 4. Lưu đơn hàng vào Database Supabase với trạng thái PENDING
    await supabaseAdmin.from('orders').insert({
      order_code: orderCode,
      user_id: user.id,
      amount,
      plan_type,
      status: 'PENDING',
      payment_link_id: paymentLinkRes.paymentLinkId || '',
      payment_url: paymentLinkRes.checkoutUrl || '',
      qr_code: paymentLinkRes.qrCode || '',
      promo_code: appliedPromo
    });

    return res.status(200).json({
      success: true,
      data: {
        orderCode,
        amount,
        checkoutUrl: paymentLinkRes.checkoutUrl,
        qrCode: paymentLinkRes.qrCode || '',
        qrImageUrl,
        qrFallbackUrl: paymentLinkRes.qrCode
          ? `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(paymentLinkRes.qrCode)}`
          : '',
        accountName: paymentLinkRes.accountName || '',
        accountNumber: paymentLinkRes.accountNumber || '',
        description: paymentLinkRes.description || cleanDesc
      }
    });
  } catch (err) {
    console.error('Error creating payment link:', err);
    return res.status(500).json({
      success: false,
      message: err?.message || 'Lỗi tạo liên kết thanh toán PayOS'
    });
  }
}
