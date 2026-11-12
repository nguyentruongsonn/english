import { supabaseAdmin, payOS, authenticateUser } from './_lib/config.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method Not Allowed' });
  }

  try {
    // 1. Xác thực người dùng nghiêm ngặt qua JWT Token
    const { user, error: authError } = await authenticateUser(req);
    if (authError || !user) {
      return res.status(401).json({ success: false, message: authError || 'Vui lòng đăng nhập' });
    }

    // 2. Kiểm tra hồ sơ hiện tại, nếu đã là VIP thì không cần tạo lại
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('is_vip, vip_plan')
      .eq('id', user.id)
      .single();

    if (profile?.is_vip) {
      return res.status(400).json({ success: false, message: 'Tài khoản của bạn đã nâng cấp gói VIP rồi!' });
    }

    const { plan_type = 'lifetime_vip', promo_code = '' } = req.body || {};
    
    // Cấu hình giá gói (VND)
    let amount = 99000; // Giá VIP Trọn đời: 99.000đ
    let description = 'Nang cap VIP tron doi';

    if (plan_type === 'monthly_vip') {
      amount = 29000; // Gói tháng: 29.000đ
      description = 'Nang cap VIP 1 thang';
    }

    // Kiểm tra mã giảm giá nếu có
    let appliedPromo = null;
    if (promo_code) {
      const cleanCode = String(promo_code).trim().toUpperCase();
      const { data: promo } = await supabaseAdmin
        .from('promo_codes')
        .select('*')
        .eq('code', cleanCode)
        .eq('is_active', true)
        .single();

      if (promo && promo.discount_percent > 0 && promo.used_count < promo.max_uses) {
        appliedPromo = cleanCode;
        amount = Math.max(2000, Math.round(amount * (100 - promo.discount_percent) / 100));
        description = `${description} ${promo.discount_percent}%`;
      }
    }

    // Tạo mã đơn hàng số nguyên ngẫu nhiên (PayOS orderCode yêu cầu số nguyên tối đa 9007199254740991)
    const orderCode = Number(String(Date.now()).slice(-6) + Math.floor(1000 + Math.random() * 9000));

    // Lấy Host URL để tạo return & cancel URL
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
    const protocol = req.headers['x-forwarded-proto'] || 'https';
    const baseUrl = `${protocol}://${host}`;

    // 3. Gọi PayOS tạo Payment Link & QR Code
    const paymentLinkData = {
      orderCode,
      amount,
      description: description.slice(0, 25), // PayOS giới hạn 25 ký tự không dấu
      returnUrl: `${baseUrl}/?payment_success=true&order_code=${orderCode}`,
      cancelUrl: `${baseUrl}/?payment_cancel=true`,
      buyerEmail: user.email || ''
    };

    const paymentLinkRes = await payOS.createPaymentLink(paymentLinkData);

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
        qrCode: paymentLinkRes.qrCode,
        accountName: paymentLinkRes.accountName,
        accountNumber: paymentLinkRes.accountNumber
      }
    });

  } catch (err) {
    console.error('Error creating payment link:', err);
    return res.status(500).json({
      success: false,
      message: err.message || 'Lỗi tạo liên kết thanh toán'
    });
  }
}
