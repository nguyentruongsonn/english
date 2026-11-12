import { supabaseAdmin, getPayOS, authenticateUser, activateUserVip, checkRateLimit, getClientIp } from './_lib/config.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, message: 'Method Not Allowed' });
  }

  const ip = getClientIp(req);
  const rl = checkRateLimit(`check-payment:${ip}`, 40, 60_000);
  if (!rl.allowed) {
    return res.status(429).json({ success: false, message: 'Quá nhiều yêu cầu kiểm tra, vui lòng chờ.' });
  }

  try {
    const { user, error: authError } = await authenticateUser(req);
    if (authError || !user) {
      return res.status(401).json({ success: false, message: authError || 'Vui lòng đăng nhập' });
    }

    const orderCode = Number(req.query?.orderCode);
    if (!Number.isInteger(orderCode) || orderCode <= 0) {
      return res.status(400).json({ success: false, message: 'orderCode không hợp lệ' });
    }

    const { data: order, error } = await supabaseAdmin
      .from('orders')
      .select('status, plan_type, amount, paid_at, promo_code')
      .eq('order_code', orderCode)
      .eq('user_id', user.id)
      .single();

    if (error || !order) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng' });
    }

    // Nếu đơn vẫn PENDING trong DB, chủ động hỏi lại server PayOS để không phụ thuộc 100% webhook
    if (order.status === 'PENDING') {
      try {
        const payOS = getPayOS();
        const linkInfo = await payOS.paymentRequests.get(orderCode);
        if (linkInfo?.status === 'PAID') {
          const paidAt = new Date().toISOString();
          await supabaseAdmin
            .from('orders')
            .update({ status: 'PAID', paid_at: paidAt, updated_at: paidAt })
            .eq('order_code', orderCode);

          await activateUserVip(user.id, order.plan_type);
          order.status = 'PAID';
          order.paid_at = paidAt;
        }
      } catch (payosErr) {
        console.warn('PayOS status fallback check skipped:', payosErr?.message);
      }
    }

    return res.status(200).json({
      success: true,
      data: {
        status: order.status,
        plan_type: order.plan_type,
        amount: order.amount,
        paid_at: order.paid_at
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}
