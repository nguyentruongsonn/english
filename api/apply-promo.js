import { supabaseAdmin, authenticateUser } from './_lib/config.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method Not Allowed' });
  }

  try {
    // 1. Xác thực người dùng nghiêm ngặt qua JWT Token
    const { user, error: authError } = await authenticateUser(req);
    if (authError || !user) {
      return res.status(401).json({ success: false, message: authError || 'Vui lòng đăng nhập trước khi áp dụng mã' });
    }

    const { promo_code = '' } = req.body || {};
    const cleanCode = String(promo_code).trim().toUpperCase();

    if (!cleanCode) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập mã khuyến mãi' });
    }

    // 2. Kiểm tra mã trong bảng promo_codes bằng Service Role (Bảo mật, chống brute force)
    const { data: promo, error: promoError } = await supabaseAdmin
      .from('promo_codes')
      .select('*')
      .eq('code', cleanCode)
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

    // 3. Nếu mã giảm 100% (Ví dụ ENGLISHVIP100) -> Kích hoạt VIP trực tiếp luôn!
    if (promo.discount_percent === 100) {
      await supabaseAdmin
        .from('profiles')
        .update({
          is_vip: true,
          vip_plan: 'promo_vip',
          vip_expires_at: null, // Trọn đời
          updated_at: new Date().toISOString()
        })
        .eq('id', user.id);

      // Tăng số lượt đã dùng của mã
      await supabaseAdmin
        .from('promo_codes')
        .update({ used_count: promo.used_count + 1 })
        .eq('code', cleanCode);

      return res.status(200).json({
        success: true,
        activated: true,
        discountPercent: 100,
        message: '🎉 Mã hợp lệ! Bạn đã được kích hoạt VIP Trọn Đời miễn phí thành công!'
      });
    }

    // 4. Nếu mã giảm theo % (ví dụ 50%) -> Trả về % giảm giá để trừ vào đơn PayOS
    return res.status(200).json({
      success: true,
      activated: false,
      discountPercent: promo.discount_percent,
      message: `Đã áp dụng mã giảm giá ${promo.discount_percent}% thành công!`
    });

  } catch (err) {
    console.error('Lỗi áp dụng mã khuyến mãi:', err);
    return res.status(500).json({ success: false, message: err.message || 'Lỗi xử lý mã' });
  }
}
