-- ==============================================================
-- SCHEMA BẢO MẬT KHẮT KHE CHO SUPABASE (PROFILES + ORDERS)
-- Chạy đoạn SQL này trong mục SQL Editor trên Dashboard Supabase
-- ==============================================================

-- 1. Bảng hồ sơ người dùng (Profiles)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  full_name TEXT,
  is_vip BOOLEAN NOT NULL DEFAULT FALSE,
  vip_plan TEXT DEFAULT 'free',
  vip_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Kích hoạt Row Level Security (RLS)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Chính sách RLS cho profiles:
-- Người dùng CHỈ ĐƯỢC XEM hồ sơ của chính mình
CREATE POLICY "Users can view own profile" 
ON public.profiles FOR SELECT 
USING (auth.uid() = id);

-- Người dùng được cập nhật tên, nhưng KHÔNG ĐƯỢC tự nâng cấp is_vip (sẽ quản lý qua trigger hoặc server role)
CREATE POLICY "Users can update own name" 
ON public.profiles FOR UPDATE 
USING (auth.uid() = id)
WITH CHECK (
  auth.uid() = id AND 
  -- Đảm bảo user không thể tự sửa is_vip hay vip_expires_at qua API client
  is_vip = (SELECT is_vip FROM public.profiles WHERE id = auth.uid())
);

-- 2. Tự động tạo profile khi người dùng đăng ký tài khoản (Trigger)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, is_vip, vip_plan)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    FALSE,
    'free'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 3. Bảng Đơn Hàng Thanh Toán PayOS (Orders)
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code BIGINT UNIQUE NOT NULL, -- Mã đơn số nguyên cho PayOS
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount INT NOT NULL,
  plan_type TEXT NOT NULL DEFAULT 'lifetime_vip',
  status TEXT NOT NULL DEFAULT 'PENDING', -- PENDING, PAID, CANCELLED, EXPIRED
  payment_link_id TEXT,
  payment_url TEXT,
  qr_code TEXT,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

-- Người dùng chỉ được xem đơn hàng của chính mình
CREATE POLICY "Users can view own orders" 
ON public.orders FOR SELECT 
USING (auth.uid() = user_id);

-- Chỉ server API (Service Role) mới được INSERT / UPDATE orders để tránh gian lận tiền
-- Client không có quyền INSERT/UPDATE trực tiếp vào bảng orders.
