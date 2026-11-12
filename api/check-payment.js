import { supabaseAdmin, authenticateUser } from './_lib/config.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, message: 'Method Not Allowed' });
  }

  try {
    const { user, error: authError } = await authenticateUser(req);
    if (authError || !user) {
      return res.status(401).json({ success: false, message: authError || 'Vui lòng đăng nhập' });
    }

    const { orderCode } = req.query;
    if (!orderCode) {
      return res.status(400).json({ success: false, message: 'Thiếu orderCode' });
    }

    const { data: order, error } = await supabaseAdmin
      .from('orders')
      .select('status, plan_type, amount, paid_at')
      .eq('order_code', orderCode)
      .eq('user_id', user.id) // Bảo vệ không cho xem đơn của người khác
      .single();

    if (error || !order) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng' });
    }

    return res.status(200).json({
      success: true,
      data: order
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}
