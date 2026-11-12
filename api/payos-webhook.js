import { supabaseAdmin, payOS } from './_lib/config.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method Not Allowed' });
  }

  try {
    const webhookData = req.body;

    // 1. Xác minh chữ ký bảo mật khắt khe (HMAC SHA-256) từ PayOS
    // Nếu dữ liệu bị kẻ xấu giả mạo hoặc sai chữ ký, hàm verifyPaymentWebhookData sẽ throw error
    const verifiedData = payOS.verifyPaymentWebhookData(webhookData);

    if (!verifiedData) {
      return res.status(400).json({ success: false, message: 'Dữ liệu webhook không hợp lệ' });
    }

    const { orderCode, code } = webhookData;

    // Mã '00' nghĩa là giao dịch chuyển khoản thành công
    if (code === '00' || verifiedData.code === '00') {
      // 2. Tìm đơn hàng tương ứng trong cơ sở dữ liệu
      const { data: order, error: orderError } = await supabaseAdmin
        .from('orders')
        .select('*')
        .eq('order_code', orderCode)
        .single();

      if (orderError || !order) {
        console.warn(`Webhook: Order ${orderCode} không tìm thấy trong database`);
        return res.status(200).json({ success: true, message: 'Order not found, acknowledged' });
      }

      // Nếu đơn đã được xử lý rồi thì bỏ qua (Idempotency)
      if (order.status === 'PAID') {
        return res.status(200).json({ success: true, message: 'Đơn hàng đã được thanh toán trước đó' });
      }

      // 3. Cập nhật trạng thái đơn hàng sang PAID
      await supabaseAdmin
        .from('orders')
        .update({
          status: 'PAID',
          paid_at: new Date().toISOString()
        })
        .eq('order_code', orderCode);

      // 4. KÍCH HOẠT VIP CHO USER (BẢO MẬT BẰNG SERVICE ROLE)
      let vipExpiresAt = null; // Trọn đời
      if (order.plan_type === 'monthly_vip') {
        const d = new Date();
        d.setDate(d.getDate() + 30);
        vipExpiresAt = d.toISOString();
      }

      await supabaseAdmin
        .from('profiles')
        .update({
          is_vip: true,
          vip_plan: order.plan_type,
          vip_expires_at: vipExpiresAt,
          updated_at: new Date().toISOString()
        })
        .eq('id', order.user_id);

      console.log(`[PAYMENT SUCCESS] Đã nâng cấp VIP thành công cho User: ${order.user_id}`);
    }

    // Luôn trả về 200 OK cho PayOS theo chuẩn Webhook
    return res.status(200).json({ success: true, message: 'Webhook xử lý thành công' });

  } catch (err) {
    console.error('Webhook error:', err);
    return res.status(400).json({ success: false, message: 'Chữ ký Webhook không hợp lệ hoặc lỗi xử lý' });
  }
}
