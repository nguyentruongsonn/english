import { supabaseAdmin, authenticateUser, checkRateLimit, getClientIp, activateUserVip } from './_lib/config.js';

const PROMO_REGEX = /^[A-Z0-9_-]{3,32}$/;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method Not Allowed' });
  }

  const ip = getClientIp(req);
  const rl = checkRateLimit(`apply-promo:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    return res.status(429).json({ success: false, message: `Thử mã quá nhiều lần, vui lòng chờ ${rl.retryAfterSec}s.` });
  }

  try {
    const { user, error: authError } = await authenticateUser(req);
    if (authError || !user) {
      return res.status(401).json({ success: false, message: authError || 'Vui lòng đăng nhập trước khi áp dụng mã' });
    }

    const rawCode = typeof req.body?.promo_code === 'string' ? req.body.promo_code.trim().toUpperCase() : '';
    if (!PROMO_REGEX.test(rawCode)) {
      return res.status(400).json({ success: false, message: 'Mã khuyến mãi chỉ gồm chữ cái, số, gạch ngang (3–32 ký tự)' });
    }

    const { data: promo, error: promoError } = await supabaseAdmin
      .from('promo_codes')
      .select('*')
      .eq('code', rawCode)
      .single();

    if (promoError || !promo) {
      return res.status(400).json({ success: false, message: 'Mã khuyến mãi không tồn tại hoặc đã hết hạn' });
    }

    if (!promo.is_active) {
      return res.status(400).json({ success: false, message: 'Mã khuyến mãi hiện đang tạm khóa' });
    }

    if (promo.used_count >= promo.max_uses) {
      return res.status(400).json({ success: false, message: 'Mã khuyến mãi đã hết lượt sử dụng' });
    }

    if (promo.expires_at && new Date(promo.expires_at) < new Date()) {
      return res.status(400).json({ success: false, message: 'Mã khuyến mãi đã quá hạn sử dụng' });
    }

    if (promo.discount_percent === 100) {
      await activateUserVip(user.id, 'promo_vip');
      await supabaseAdmin
        .from('promo_codes')
        .update({ used_count: promo.used_count + 1 })
        .eq('code', rawCode);

      return res.status(200).json({
        success: true,
        activated: true,
        discountPercent: 100,
        message: '🎉 Mã hợp lệ! Bạn đã được kích hoạt VIP Trọn Đời miễn phí!'
      });
    }

    return res.status(200).json({
      success: true,
      activated: false,
      discountPercent: promo.discount_percent,
      message: `Đã áp dụng mã giảm ${promo.discount_percent}%! Bấm Quét mã VietQR để thanh toán.`
    });
  } catch (err) {
    console.error('Lỗi áp dụng mã khuyến mãi:', err);
    return res.status(500).json({ success: false, message: err.message || 'Lỗi xử lý mã' });
  }
}
