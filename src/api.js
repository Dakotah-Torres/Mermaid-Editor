// Thin client for the mermade server API.

function deviceName() {
  const saved = localStorage.getItem("mermade-device");
  if (saved) return saved;
  const ua = navigator.userAgent;
  const touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  if (/iPad/.test(ua) || touchMac) return "iPad";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/Android/.test(ua)) return "Android";
  if (/Macintosh/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  if (/Linux/.test(ua)) return "Linux laptop";
  return "browser";
}

export const DEVICE = deviceName();

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || `Request failed (${status})`);
    this.status = status;
    this.body = body;
  }
}

async function request(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", "X-Device": DEVICE },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    const offline = new ApiError(0, { error: "Can't reach the server" });
    offline.offline = true;
    throw offline;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

const enc = encodeURIComponent;
const fileUrl = (project, name) => `/api/projects/${enc(project)}/files/${enc(name)}`;

export const api = {
  projects: () => request("GET", "/api/projects"),
  project: (id) => request("GET", `/api/projects/${enc(id)}`),
  createProject: (data) => request("POST", "/api/projects", data),
  updateProject: (id, data) => request("PATCH", `/api/projects/${enc(id)}`, data),
  deleteProject: (id) => request("DELETE", `/api/projects/${enc(id)}`),
  exportUrl: (id) => `/api/projects/${enc(id)}/export.zip`,

  file: (project, name) => request("GET", fileUrl(project, name)),
  createFile: (project, name, content) => request("POST", `/api/projects/${enc(project)}/files`, { name, content }),
  saveFile: (project, name, content, baseMtime, force = false) =>
    request("PUT", fileUrl(project, name), { content, baseMtime, force }),
  renameFile: (project, name, newName) => request("PATCH", fileUrl(project, name), { name: newName }),
  deleteFile: (project, name) => request("DELETE", fileUrl(project, name)),

  history: (project, name) => request("GET", `${fileUrl(project, name)}/history`),
  version: (project, name, id) => request("GET", `${fileUrl(project, name)}/history/${enc(id)}`),
  nameVersion: (project, name, label) => request("POST", `${fileUrl(project, name)}/history`, { label }),
};
