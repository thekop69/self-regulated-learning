const STUDENT_TOKEN = "srl.studentToken";
const TEACHER = "srl.teacher";

export function getStudentToken() {
  return localStorage.getItem(STUDENT_TOKEN);
}
export function setStudentToken(t: string | null) {
  if (t) localStorage.setItem(STUDENT_TOKEN, t);
  else localStorage.removeItem(STUDENT_TOKEN);
}
export function getTeacher(): { code: string; key: string } | null {
  try {
    return JSON.parse(localStorage.getItem(TEACHER) || "null");
  } catch {
    return null;
  }
}
export function setTeacher(t: { code: string; key: string } | null) {
  if (t) localStorage.setItem(TEACHER, JSON.stringify(t));
  else localStorage.removeItem(TEACHER);
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body: unknown, headers: Record<string, string>): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error || `Request failed (${res.status})`);
  return data as T;
}

export const student = {
  get: <T,>(path: string) => request<T>("GET", path, undefined, authStudent()),
  post: <T,>(path: string, body: unknown = {}) => request<T>("POST", path, body, authStudent()),
};
function authStudent(): Record<string, string> {
  const t = getStudentToken();
  return t ? { Authorization: `Bearer ${t}` } : {};
}

function authTeacher(): Record<string, string> {
  const t = getTeacher();
  return t ? { Authorization: `Bearer ${t.key}`, "X-Class-Code": t.code } : {};
}
export const teacher = {
  get: <T,>(path: string) => request<T>("GET", path, undefined, authTeacher()),
  post: <T,>(path: string, body: unknown = {}) => request<T>("POST", path, body, authTeacher()),
  patch: <T,>(path: string, body: unknown = {}) => request<T>("PATCH", path, body, authTeacher()),
  async download(path: string, filename: string) {
    const res = await fetch(path, { headers: authTeacher() });
    if (!res.ok) throw new ApiError(res.status, "Download failed");
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  },
};

export const publicApi = {
  get: <T,>(path: string) => request<T>("GET", path, undefined, {}),
  post: <T,>(path: string, body: unknown) => request<T>("POST", path, body, {}),
};

/** A link that signs a teacher straight into their dashboard. The key sits after #, so it never reaches the server's logs. */
export function teacherLink(code: string, key: string) {
  return `${location.origin}/teacher#class=${encodeURIComponent(code)}&key=${encodeURIComponent(key)}`;
}
/** A link that opens the join page with the class code already filled in. */
export function studentLink(code: string) {
  return `${location.origin}/join?code=${encodeURIComponent(code)}`;
}
/** Reads a teacher sign-in link (#class=...&key=...), saves it, and tidies the address bar. */
export function takeTeacherLinkFromUrl(): { code: string; key: string } | null {
  const h = new URLSearchParams(location.hash.replace(/^#/, ""));
  const code = h.get("class");
  const key = h.get("key");
  if (!code || !key) return null;
  const creds = { code: code.trim().toUpperCase(), key: key.trim() };
  setTeacher(creds);
  history.replaceState({}, "", location.pathname);
  return creds;
}
