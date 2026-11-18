import { supabase, Profile, Course, AttendanceSession, AttendanceRecord, QrScanResponse } from "./supabase";

export const NMU_DEMO_CREDENTIALS = {
  student: {
    email: "youssef223101408@nmu.edu.eg",
    name: "Youssef Radwan",
    id: "223101408",
    role: "student" as const,
    subtitle: "Student access only",
  },
  instructor: {
    email: "tarek.elsayed@nmu.edu.eg",
    name: "Dr. Tarek El-Sayed",
    id: "INS-1042",
    role: "instructor" as const,
    subtitle: "Instructor access only",
  },
  admin: {
    email: "admin.suas@nmu.edu.eg",
    name: "Eng. Mona Hassan",
    id: "ADM-0001",
    role: "admin" as const,
    subtitle: "Admin access only",
  },
};

export const INITIAL_STUDENTS = [
  { id: "30000000-0000-0000-0000-000000000001", full_name: "Youssef Radwan", email: "youssef223101408@nmu.edu.eg", student_no: "223101408", role: "student" as const, is_active: true },
  { id: "30000000-0000-0000-0000-000000000002", full_name: "Abdelrahman Mohamed", email: "abdelrahman223101230@nmu.edu.eg", student_no: "223101230", role: "student" as const, is_active: true },
  { id: "30000000-0000-0000-0000-000000000003", full_name: "Abdelrahman Shoman", email: "abdelrahman223101221@nmu.edu.eg", student_no: "223101221", role: "student" as const, is_active: true },
  { id: "30000000-0000-0000-0000-000000000004", full_name: "Ahmed Tawakkol", email: "ahmed223101120@nmu.edu.eg", student_no: "223101120", role: "student" as const, is_active: true },
];

export const INITIAL_COURSES: Course[] = [
  { id: "40000000-0000-0000-0000-000000000001", code: "CS302", title: "Software Engineering", room: "A204", instructor_id: "10000000-0000-0000-0000-000000000001", is_active: true },
  { id: "40000000-0000-0000-0000-000000000002", code: "CS301", title: "Database Systems", room: "B102", instructor_id: "10000000-0000-0000-0000-000000000001", is_active: true },
  { id: "40000000-0000-0000-0000-000000000003", code: "CS303", title: "Computer Networks", room: "C105", instructor_id: "10000000-0000-0000-0000-000000000001", is_active: true },
  { id: "40000000-0000-0000-0000-000000000004", code: "MA301", title: "Applied Statistics", room: "B210", instructor_id: "10000000-0000-0000-0000-000000000001", is_active: true },
];

let localActiveSession: AttendanceSession | null = {
  id: "50000000-0000-0000-0000-000000000001",
  course_id: "40000000-0000-0000-0000-000000000001",
  qr_token: "NMU-4829",
  status: "Active",
  created_at: new Date().toISOString(),
  expires_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
};

let localAttendanceRecords: (AttendanceRecord & { student?: Profile })[] = [
  {
    id: "rec-1",
    session_id: "50000000-0000-0000-0000-000000000001",
    student_id: "30000000-0000-0000-0000-000000000002",
    scanned_at: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
    status: "Present",
    student: INITIAL_STUDENTS[1],
  },
];

let localUsers: Profile[] = [
  ...INITIAL_STUDENTS,
  { id: "10000000-0000-0000-0000-000000000001", full_name: "Dr. Tarek El-Sayed", email: "tarek.elsayed@nmu.edu.eg", student_no: "INS-1042", role: "instructor", is_active: true },
  { id: "20000000-0000-0000-0000-000000000001", full_name: "Eng. Mona Hassan", email: "admin.suas@nmu.edu.eg", student_no: "ADM-0001", role: "admin", is_active: true },
];

let localCourses: Course[] = [...INITIAL_COURSES];

export async function checkTablesExist(): Promise<boolean> {
  try {
    const { error } = await supabase.from("profiles").select("id").limit(1);
    return !error;
  } catch {
    return false;
  }
}

// ----------------------------------------------------------------------
// User Profiles & Admin
// ----------------------------------------------------------------------

export async function fetchAllUsers(): Promise<Profile[]> {
  try {
    const { data, error } = await supabase.from("profiles").select("*").order("created_at", { ascending: false });
    if (!error && data && data.length > 0) {
      return data as Profile[];
    }
  } catch (err) {
    console.warn("Using fallback local users", err);
  }
  return localUsers;
}

export async function toggleUserProfileStatus(id: string, currentStatus: boolean): Promise<boolean> {
  const nextStatus = !currentStatus;
  try {
    const { error } = await supabase.from("profiles").update({ is_active: nextStatus }).eq("id", id);
    if (!error) {
      localUsers = localUsers.map((u) => (u.id === id ? { ...u, is_active: nextStatus } : u));
      return true;
    }
  } catch (err) {
    console.warn("Toggle profile error", err);
  }
  localUsers = localUsers.map((u) => (u.id === id ? { ...u, is_active: nextStatus } : u));
  return true;
}

export async function createNewUser(userData: {
  full_name: string;
  email: string;
  role: "student" | "instructor" | "admin";
  student_no: string;
  password?: string;
}): Promise<{ success: boolean; error?: string; user?: Profile }> {
  const password = userData.password || "SUAS2026!";
  try {
    const { data: authData, error: authErr } = await supabase.auth.signUp({
      email: userData.email,
      password,
      options: {
        data: {
          full_name: userData.full_name,
          role: userData.role,
          student_no: userData.student_no,
        },
      },
    });

    if (authErr && !authErr.message.includes("already registered")) {
      console.warn("Auth signup failed, checking profiles fallback", authErr);
    }

    const userId = authData?.user?.id || `user-${Date.now()}`;
    const newProfile: Profile = {
      id: userId,
      full_name: userData.full_name,
      email: userData.email,
      role: userData.role,
      student_no: userData.student_no,
      is_active: true,
    };

    const { error: profileErr } = await supabase.from("profiles").upsert(newProfile);
    if (!profileErr) {
      return { success: true, user: newProfile };
    }
  } catch (err: any) {
    console.warn("Database insert fallback", err);
  }

  const fallbackProfile: Profile = {
    id: `local-${Date.now()}`,
    full_name: userData.full_name,
    email: userData.email,
    role: userData.role,
    student_no: userData.student_no,
    is_active: true,
  };
  localUsers = [fallbackProfile, ...localUsers];
  return { success: true, user: fallbackProfile };
}

// ----------------------------------------------------------------------
// Courses
// ----------------------------------------------------------------------

export async function fetchAllCourses(): Promise<Course[]> {
  try {
    const { data, error } = await supabase.from("courses").select("*").order("code", { ascending: true });
    if (!error && data && data.length > 0) {
      return data as Course[];
    }
  } catch (err) {
    console.warn("Using fallback local courses", err);
  }
  return localCourses;
}

export async function createCourse(course: {
  code: string;
  title: string;
  room?: string;
  instructor_id?: string;
}): Promise<{ success: boolean; course?: Course; error?: string }> {
  try {
    const newCourse = {
      code: course.code.toUpperCase().trim(),
      title: course.title.trim(),
      room: course.room?.trim() || "A204",
      instructor_id: course.instructor_id || null,
      is_active: true,
    };
    const { data, error } = await supabase.from("courses").insert(newCourse).select().single();
    if (!error && data) {
      localCourses = [data as Course, ...localCourses];
      return { success: true, course: data as Course };
    }
  } catch (err: any) {
    console.warn("Course insert fallback", err);
  }

  const fallbackCourse: Course = {
    id: `course-${Date.now()}`,
    code: course.code.toUpperCase().trim(),
    title: course.title.trim(),
    room: course.room?.trim() || "A204",
    instructor_id: course.instructor_id || null,
    is_active: true,
  };
  localCourses = [fallbackCourse, ...localCourses];
  return { success: true, course: fallbackCourse };
}

// ----------------------------------------------------------------------
// Attendance Sessions & Realtime Roster
// ----------------------------------------------------------------------

export async function createAttendanceSession(
  courseId: string,
  durationMinutes: number = 2
): Promise<AttendanceSession> {
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  const token = `NMU-${randomSuffix}`;
  const expiresAt = new Date(Date.now() + durationMinutes * 60 * 1000).toISOString();

  try {
    const { data, error } = await supabase
      .from("attendance_sessions")
      .insert({
        course_id: courseId,
        qr_token: token,
        status: "Active",
        expires_at: expiresAt,
      })
      .select()
      .single();

    if (!error && data) {
      localActiveSession = data as AttendanceSession;
      return localActiveSession;
    }
  } catch (err) {
    console.warn("Create session fallback to local", err);
  }

  localActiveSession = {
    id: `session-${Date.now()}`,
    course_id: courseId,
    qr_token: token,
    status: "Active",
    created_at: new Date().toISOString(),
    expires_at: expiresAt,
  };
  return localActiveSession;
}

export async function closeAttendanceSession(sessionId: string): Promise<void> {
  try {
    await supabase.from("attendance_sessions").update({ status: "Closed" }).eq("id", sessionId);
  } catch (err) {
    console.warn("Close session fallback", err);
  }
  if (localActiveSession && localActiveSession.id === sessionId) {
    localActiveSession.status = "Closed";
  }
}

export async function fetchSessionAttendanceRecords(sessionId: string): Promise<
  (AttendanceRecord & { student?: Profile })[]
> {
  try {
    const { data, error } = await supabase
      .from("attendance_records")
      .select("*, student:profiles(*)")
      .eq("session_id", sessionId)
      .order("scanned_at", { ascending: false });

    if (!error && data) {
      return data as (AttendanceRecord & { student?: Profile })[];
    }
  } catch (err) {
    console.warn("Fetch attendance records fallback", err);
  }

  return localAttendanceRecords.filter((r) => r.session_id === sessionId);
}

// ----------------------------------------------------------------------
// Student QR Check-in via RPC & Realtime
// ----------------------------------------------------------------------

export async function submitQrAttendance(
  token: string,
  studentId: string
): Promise<QrScanResponse> {
  const cleanToken = token.trim().toUpperCase();

  try {
    const { data, error } = await supabase.rpc("submit_qr_attendance", {
      p_token: cleanToken,
      p_student_id: studentId,
    });

    if (!error && data) {
      return data as QrScanResponse;
    }
    if (error && !error.message.includes("Could not find the function")) {
      console.warn("RPC returned error:", error);
    }
  } catch (err) {
    console.warn("RPC call error, using local fallback validator", err);
  }

  // Resilient fallback logic when SQL schema has not yet been executed in Supabase SQL editor:
  if (!localActiveSession) {
    return { success: false, code: "INVALID", message: "Invalid QR code." };
  }

  if (cleanToken !== localActiveSession.qr_token.toUpperCase()) {
    if (cleanToken === "CS405") {
      return { success: false, code: "NOT_ENROLLED", message: "You are not enrolled in this course." };
    }
    return { success: false, code: "INVALID", message: "Invalid QR code." };
  }

  if (localActiveSession.status !== "Active" || new Date() >= new Date(localActiveSession.expires_at)) {
    return { success: false, code: "EXPIRED", message: "QR token has expired or session is closed." };
  }

  const alreadyScanned = localAttendanceRecords.some(
    (r) => r.session_id === localActiveSession!.id && r.student_id === studentId
  );

  if (alreadyScanned) {
    return { success: false, code: "DUPLICATE", message: "Attendance already recorded for this session." };
  }

  const studentProfile = localUsers.find((u) => u.id === studentId) || INITIAL_STUDENTS[0];
  const newRec: AttendanceRecord & { student?: Profile } = {
    id: `rec-${Date.now()}`,
    session_id: localActiveSession.id,
    student_id: studentId,
    scanned_at: new Date().toISOString(),
    status: "Present",
    student: studentProfile,
  };
  localAttendanceRecords = [newRec, ...localAttendanceRecords];

  return { success: true, code: "SUCCESS", message: "Attendance recorded successfully!" };
}
