/**
 * Supabase Client & Authentication Helper (Client-side)
 * Cung cấp đăng ký, đăng nhập, theo dõi trạng thái VIP và sync tiến độ học.
 */

const SUPABASE_URL = 'https://rttlqhjhgvgooqreqpmf.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_sbrLExml64CGhVhvIfdjJA_7kp2tD7-';

let supabaseClient = null;

export const AuthService = {
  getClient() {
    if (!supabaseClient && typeof window !== 'undefined' && window.supabase) {
      supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });
    }
    return supabaseClient;
  },

  async signUp(email, password, fullName = '') {
    const client = this.getClient();
    if (!client) throw new Error('Supabase client chưa sẵn sàng');

    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName }
      }
    });

    if (error) throw error;
    return data;
  },

  async signIn(email, password) {
    const client = this.getClient();
    if (!client) throw new Error('Supabase client chưa sẵn sàng');

    const { data, error } = await client.auth.signInWithPassword({
      email,
      password
    });

    if (error) throw error;
    return data;
  },

  async signOut() {
    const client = this.getClient();
    if (client) {
      await client.auth.signOut();
    }
  },

  async getCurrentSession() {
    const client = this.getClient();
    if (!client) return null;
    const { data: { session } } = await client.auth.getSession();
    return session;
  },

  async getCurrentProfile() {
    const client = this.getClient();
    if (!client) return null;

    const session = await this.getCurrentSession();
    if (!session?.user) return null;

    const { data: profile, error } = await client
      .from('profiles')
      .select('*')
      .eq('id', session.user.id)
      .single();

    if (error) {
      console.warn('Lỗi lấy profile:', error);
      return {
        id: session.user.id,
        email: session.user.email,
        is_vip: false,
        vip_plan: 'free'
      };
    }

    return profile;
  },

  onAuthStateChange(callback) {
    const client = this.getClient();
    if (!client) return () => {};
    const { data: { subscription } } = client.auth.onAuthStateChange(callback);
    return () => subscription.unsubscribe();
  }
};
