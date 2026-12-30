// angle-time.exe: builds GLSL ES programs through ANGLE's D3D11 backend (FXC) and times each link.
// usage: angle-time.exe list.txt [dumpdir]   list: lines "label<TAB>vs_path<TAB>fs_path"
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
static double cpuMs(void) { FILETIME a, b, k, u; GetProcessTimes(GetCurrentProcess(), &a, &b, &k, &u); ULARGE_INTEGER K, U; K.LowPart = k.dwLowDateTime; K.HighPart = k.dwHighDateTime; U.LowPart = u.dwLowDateTime; U.HighPart = u.dwHighDateTime; return (double)(K.QuadPart + U.QuadPart) / 10000.0; }
#include <string.h>
typedef void *EGLDisplay, *EGLConfig, *EGLSurface, *EGLContext; typedef int EGLint; typedef unsigned int EGLBoolean, EGLenum;
typedef unsigned int GLuint, GLenum; typedef int GLint, GLsizei; typedef char GLchar;
static EGLDisplay (__stdcall *eglGetPlatformDisplayEXT)(EGLenum, void*, const EGLint*);
static EGLBoolean (__stdcall *eglInitialize)(EGLDisplay, EGLint*, EGLint*);
static EGLBoolean (__stdcall *eglChooseConfig)(EGLDisplay, const EGLint*, EGLConfig*, EGLint, EGLint*);
static EGLSurface (__stdcall *eglCreatePbufferSurface)(EGLDisplay, EGLConfig, const EGLint*);
static EGLContext (__stdcall *eglCreateContext)(EGLDisplay, EGLConfig, EGLContext, const EGLint*);
static EGLBoolean (__stdcall *eglMakeCurrent)(EGLDisplay, EGLSurface, EGLSurface, EGLContext);
static EGLint (__stdcall *eglGetError)(void);
static void *(__stdcall *eglGetProcAddress)(const char*);
static GLuint (__stdcall *glCreateShader)(GLenum); static void (__stdcall *glShaderSource)(GLuint, GLsizei, const GLchar**, const GLint*);
static void (__stdcall *glCompileShader)(GLuint); static GLuint (__stdcall *glCreateProgram)(void);
static void (__stdcall *glAttachShader)(GLuint, GLuint); static void (__stdcall *glLinkProgram)(GLuint);
static void (__stdcall *glGetProgramiv)(GLuint, GLenum, GLint*); static void (__stdcall *glGetShaderiv)(GLuint, GLenum, GLint*);
static void (__stdcall *glGetProgramInfoLog)(GLuint, GLsizei, GLsizei*, GLchar*); static void (__stdcall *glGetShaderInfoLog)(GLuint, GLsizei, GLsizei*, GLchar*);
static void (__stdcall *glGetTranslatedShaderSourceANGLE)(GLuint, GLsizei, GLsizei*, GLchar*);
static void (__stdcall *glDeleteProgram)(GLuint); static void (__stdcall *glDeleteShader)(GLuint);
static const unsigned char *(__stdcall *glGetString)(GLenum);
static void (__stdcall *glMaxShaderCompilerThreadsKHR)(GLuint);
static char *slurp(const char *p) { FILE *f = fopen(p, "rb"); if (!f) return 0; fseek(f, 0, 2); long n = ftell(f); fseek(f, 0, 0); char *b = malloc(n + 1); fread(b, 1, n, f); b[n] = 0; fclose(f); return b; }
static double now(void) { LARGE_INTEGER c, q; QueryPerformanceCounter(&c); QueryPerformanceFrequency(&q); return (double)c.QuadPart * 1000.0 / q.QuadPart; }
#define L(h, n) *(void**)&n = (void*)GetProcAddress(h, #n); if (!n) { fprintf(stderr, "no %s\n", #n); return 2; }
static void dump(GLuint s, const char *dir, const char *label, const char *ext) {
  if (!dir || !glGetTranslatedShaderSourceANGLE) return; GLint n = 0; glGetShaderiv(s, 0x93A0, &n); if (n <= 0) return;
  char *b = malloc(n + 1); glGetTranslatedShaderSourceANGLE(s, n, 0, b); char p[1024]; snprintf(p, sizeof p, "%s/%s.%s.hlsl", dir, label, ext);
  for (char *c = p + strlen(dir) + 1; *c; c++) if (*c == ' ' || *c == '#' || *c == '/') *c = '_';
  FILE *f = fopen(p, "wb"); if (f) { fwrite(b, 1, strlen(b), f); fclose(f); } free(b);
}
int main(int argc, char **argv) {
  if (argc < 2) { fprintf(stderr, "usage: angle-time list.txt [dumpdir]\n"); return 1; }
  HMODULE e = LoadLibraryA("libEGL.dll"), g = LoadLibraryA("libGLESv2.dll"); if (!e || !g) { fprintf(stderr, "load fail %lu\n", GetLastError()); return 2; }
  L(e, eglInitialize) L(e, eglChooseConfig) L(e, eglCreatePbufferSurface) L(e, eglCreateContext) L(e, eglMakeCurrent) L(e, eglGetError) L(e, eglGetProcAddress)
  *(void**)&eglGetPlatformDisplayEXT = eglGetProcAddress("eglGetPlatformDisplayEXT");
  L(g, glCreateShader) L(g, glShaderSource) L(g, glCompileShader) L(g, glCreateProgram) L(g, glAttachShader) L(g, glLinkProgram) L(g, glGetProgramiv) L(g, glGetShaderiv)
  L(g, glGetProgramInfoLog) L(g, glGetShaderInfoLog) L(g, glDeleteProgram) L(g, glDeleteShader) L(g, glGetString)
  *(void**)&glGetTranslatedShaderSourceANGLE = (void*)GetProcAddress(g, "glGetTranslatedShaderSourceANGLE");
  const char *dt = getenv("ANGLE_DEVICE"); int warp = dt && !strcmp(dt, "warp");
  EGLint da[] = { 0x3203, 0x3208, 0x3209, warp ? 0x320B : 0x320A, 0x3038 };
  EGLDisplay d = eglGetPlatformDisplayEXT(0x3202, (void*)0, da); EGLint ma, mi;
  if (!eglInitialize(d, &ma, &mi)) { fprintf(stderr, "eglInitialize failed 0x%x\n", eglGetError()); return 3; }
  EGLint ca[] = { 0x3024, 8, 0x3023, 8, 0x3022, 8, 0x3021, 8, 0x3040, 0x40, 0x3033, 1, 0x3038 }; EGLConfig cfg; EGLint nc;
  if (!eglChooseConfig(d, ca, &cfg, 1, &nc) || !nc) { fprintf(stderr, "no config 0x%x\n", eglGetError()); return 3; }
  EGLint sa[] = { 0x3057, 16, 0x3056, 16, 0x3038 }; EGLSurface s = eglCreatePbufferSurface(d, cfg, sa);
  EGLint xa[] = { 0x3098, 3, 0x3038 }; EGLContext c = eglCreateContext(d, cfg, 0, xa);
  if (!c || !eglMakeCurrent(d, s, s, c)) { fprintf(stderr, "context failed 0x%x\n", eglGetError()); return 3; }
  fprintf(stderr, "renderer: %s | %s\n", glGetString(0x1F01), glGetString(0x1F02));
  *(void**)&glMaxShaderCompilerThreadsKHR = (void*)GetProcAddress(g, "glMaxShaderCompilerThreadsKHR");
  if (getenv("ANGLE_PARALLEL") && *getenv("ANGLE_PARALLEL")) {
    // every program kicked, then polled with COMPLETION_STATUS_KHR (0x91B1) until all are done: the loading screen's way
    if (glMaxShaderCompilerThreadsKHR) glMaxShaderCompilerThreadsKHR(0xFFFFFFFF); else fprintf(stderr, "no glMaxShaderCompilerThreadsKHR\n");
    char *lst = slurp(argv[1]); GLuint P[512]; char *lab[512]; double done[512]; int np = 0; double t0 = now();
    for (char *line = strtok(lst, "\r\n"); line && np < 512; line = strtok(0, "\r\n")) {
      char *t1 = strchr(line, '\t'); if (!t1) continue; *t1 = 0; char *t2 = strchr(t1 + 1, '\t'); if (!t2) continue; *t2 = 0;
      char *vs = slurp(t1 + 1), *fs = slurp(t2 + 1); const char *pv = vs, *pf = fs;
      GLuint v = glCreateShader(0x8B31), f = glCreateShader(0x8B30); glShaderSource(v, 1, &pv, 0); glShaderSource(f, 1, &pf, 0); glCompileShader(v); glCompileShader(f);
      GLuint p = glCreateProgram(); glAttachShader(p, v); glAttachShader(p, f); glLinkProgram(p); lab[np] = line; done[np] = 0; P[np++] = p;
    }
    double tk = now(); fprintf(stderr, "kicked %d in %.0f ms\n", np, tk - t0); int left = np;
    while (left) { for (int i = 0; i < np; i++) if (!done[i]) { GLint c = 0; glGetProgramiv(P[i], 0x91B1, &c); if (c) { done[i] = now() - t0; left--; GLint ok = 0; glGetProgramiv(P[i], 0x8B82, &ok); printf("%s\t0\t%.0f\t%s\n", lab[i], done[i], ok ? "ok" : "FAIL"); fflush(stdout); } } Sleep(5); }
    printf("WALL\t0\t%.0f\tok\n", now() - t0); return 0;
  }
  char *list = slurp(argv[1]); const char *dir = argc > 2 ? argv[2] : 0; if (!list) return 4;
  for (char *line = strtok(list, "\r\n"); line; line = strtok(0, "\r\n")) {
    char *t1 = strchr(line, '\t'); if (!t1) continue; *t1 = 0; char *t2 = strchr(t1 + 1, '\t'); if (!t2) continue; *t2 = 0;
    char *vs = slurp(t1 + 1), *fs = slurp(t2 + 1); if (!vs || !fs) { printf("%s\tMISSING\n", line); fflush(stdout); continue; }
    double t0 = now(); GLuint v = glCreateShader(0x8B31), f = glCreateShader(0x8B30); const char *pv = vs, *pf = fs;
    glShaderSource(v, 1, &pv, 0); glShaderSource(f, 1, &pf, 0); glCompileShader(v); glCompileShader(f);
    GLuint p = glCreateProgram(); glAttachShader(p, v); glAttachShader(p, f); double t1c = now(), c1 = cpuMs(); glLinkProgram(p); GLint ok = 0; glGetProgramiv(p, 0x8B82, &ok); double t2l = now(), c2 = cpuMs();
    printf("%s\t%.0f\t%.0f\t%s\t%.0f\n", line, t1c - t0, t2l - t1c, ok ? "ok" : "FAIL", c2 - c1); fflush(stdout);
    if (!ok) { char log[4096]; glGetProgramInfoLog(p, sizeof log, 0, log); fprintf(stderr, "[%s] %s\n", line, log); glGetShaderInfoLog(f, sizeof log, 0, log); fprintf(stderr, "fs: %s\n", log); glGetShaderInfoLog(v, sizeof log, 0, log); fprintf(stderr, "vs: %s\n", log); }
    dump(v, dir, line, "vs"); dump(f, dir, line, "fs");
    glDeleteProgram(p); glDeleteShader(v); glDeleteShader(f); free(vs); free(fs);
  }
  return 0;
}
