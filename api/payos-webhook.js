import { supabaseAdmin, getPayOS, activateUserVip } from './_lib/config.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method Not Allowed' });
  }

  try {
    const webhookData = req.body;
    const payOS = getPayOS();

    // 1. Xác minh chữ ký HMAC SHA-256 chuẩn PayOS v2 (async verify)
    const verifiedData = await payOS.webhooks.verify(webhookData);
    if (!verifiedData) {
      return res.status(400).json({ success: false, message: 'Chữ ký Webhook không hợp lệ' });
    }

    const orderCode = verifiedData.orderCode || webhookData?.data?.orderCode || webhookData?.orderCode;
    const code = webhookData?.code || verifiedData?.code;

    if (code === '00' && orderCode) {
      const { data: order, error: orderError } = await supabaseAdmin
        .from('orders')
        .select('*')
        .eq('order_code', orderCode)
        .single();

      if (orderError || !order) {
        return res.status(200).json({ success: true, message: 'Order not found, acknowledged' });
      }

      if (order.status === 'PAID') {
        return res.status(200).json({ success: true, message: 'Đơn hàng đã được thanh toán trước đó' });
      }

      // Kiểm tra khớp số tiền tránh gian lận
      if (typeof verifiedData.amount === 'number' && verifiedData.amount < order.amount) {
        return res.status(400).json({ success: false, message: 'Số tiền thanh toán không đủ' });
      }

      await supabaseAdmin
        .from('orders')
        .update({
          status: 'PAID',
          paid_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .eq('order_code', orderCode);

      if (order.promo_code) {
        const { data: promo } = await supabaseAdmin
          .from('promo_codes')
          .select('used_count')
          .eq('code', order.promo_code)
          .single();
        if (promo) {
          await supabaseAdmin
            .from('promo_codes')
            .update({ used_count: (promo.used_count || 0) + 1 })
            .eq('code', order.promo_code);
        }
      }

      await activateUserVip(order.user_id, order.plan_type);
      console.log(`[PAYMENT SUCCESS] Kích hoạt VIP thành công cho User: ${order.user_id}`);
    }

    return res.status(200).json({ success: true, message: 'Webhook xử lý thành công' });
  } catch (err) {
    console.error('Webhook error:', err);
    return res.status(400).json({ success: false, message: 'Chữ ký Webhook không hợp lệ hoặc lỗi xử lý' });
  }
}
