import { createClient } from "@supabase/supabase-js";

const supabaseUrl =
  (import.meta.env.VITE_SUPABASE_URL as string) ||
  "https://scutgyfesujjklxzrngy.supabase.co";

const supabasePublishableKey =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string) ||
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string) ||
  "sb_publishable_YhwS2vutAK82Aj_wqvSYyQ_uYHKiUrZ";

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
});

export type UserRole = "student" | "instructor" | "admin";

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  student_no: string | null;
  is_active: boolean;
  created_at?: string;
}

export interface Course {
  id: string;
  code: string;
  title: string;
  instructor_id: string | null;
  room?: string | null;
  is_active: boolean;
  created_at?: string;
}

export interface Enrollment {
  id: string;
  student_id: string;
  course_id: string;
  created_at?: string;
}

export interface AttendanceSession {
  id: string;
  course_id: string;
  qr_token: string;
  status: "Active" | "Closed";
  created_at: string;
  expires_at: string;
}

export interface AttendanceRecord {
  id: string;
  session_id: string;
  student_id: string;
  scanned_at: string;
  status: string;
}

export interface QrScanResponse {
  success: boolean;
  code?: "INVALID" | "EXPIRED" | "NOT_ENROLLED" | "DUPLICATE" | string;
  message: string;
}
