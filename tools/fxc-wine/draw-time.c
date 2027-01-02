// draw-time.exe: links GLSL ES programs through ANGLE's D3D11 backend (FXC) and draws each once into a framebuffer of given color formats, timing the link and the first draw
// (docs/engine/d3d-outputs.md). On Direct3D 11 a draw whose output layout differs from the link's builds another pixel shader with FXC inside the draw: the draw's time shows it, and the
// FXC proxy's log (fxc-log-proxy.c, fxclog.txt) counts it.
// usage: draw-time.exe list.txt    list: lines "label<TAB>vs_path<TAB>fs_path<TAB>formats"   formats: comma-separated color attachments, e.g. rgba16f,r32f  or  rgba32ui  (none: no color)
// prints: label<TAB>link ms<TAB>first draw ms<TAB>second draw ms<TAB>ok|FAIL<TAB>gl error<TAB>fxc-in-draw <compiles> <ms> (from the FXC proxy's log, fxclog.txt)
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
typedef void *EGLDisplay, *EGLConfig, *EGLSurface, *EGLContext; typedef int EGLint; typedef unsigned int EGLBoolean, EGLenum;
typedef unsigned int GLuint, GLenum, GLbitfield; typedef int GLint, GLsizei; typedef char GLchar; typedef ptrdiff_t GLsizeiptr;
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
static void (__stdcall *glUseProgram)(GLuint); static void (__stdcall *glDrawArrays)(GLenum, GLint, GLsizei); static void (__stdcall *glFinish)(void);
static void (__stdcall *glGenFramebuffers)(GLsizei, GLuint*); static void (__stdcall *glBindFramebuffer)(GLenum, GLuint);
static void (__stdcall *glGenTextures)(GLsizei, GLuint*); static void (__stdcall *glBindTexture)(GLenum, GLuint);
static void (__stdcall *glTexStorage2D)(GLenum, GLsizei, GLenum, GLsizei, GLsizei);
static void (__stdcall *glFramebufferTexture2D)(GLenum, GLenum, GLenum, GLuint, GLint);
static void (__stdcall *glDrawBuffers)(GLsizei, const GLenum*); static GLenum (__stdcall *glGetError)(void);
static void (__stdcall *glGenRenderbuffers)(GLsizei, GLuint*); static void (__stdcall *glBindRenderbuffer)(GLenum, GLuint);
static void (__stdcall *glRenderbufferStorage)(GLenum, GLenum, GLsizei, GLsizei); static void (__stdcall *glFramebufferRenderbuffer)(GLenum, GLenum, GLenum, GLuint);
static void (__stdcall *glGenBuffers)(GLsizei, GLuint*); static void (__stdcall *glBindBuffer)(GLenum, GLuint); static void (__stdcall *glBufferData)(GLenum, GLsizeiptr, const void*, GLenum);
static void (__stdcall *glBindBufferBase)(GLenum, GLuint, GLuint); static void (__stdcall *glViewport)(GLint, GLint, GLsizei, GLsizei);
static void (__stdcall *glGenVertexArrays)(GLsizei, GLuint*); static void (__stdcall *glBindVertexArray)(GLuint);
static void (__stdcall *glGetActiveUniform)(GLuint, GLuint, GLsizei, GLsizei*, GLint*, GLenum*, GLchar*); static GLint (__stdcall *glGetUniformLocation)(GLuint, const GLchar*);
static void (__stdcall *glUniform1i)(GLint, GLint);
// (the FXC proxy's log: the ms of the compiles after line `from`, and how many)
static int fxcLines(double *ms, int from) { FILE *f = fopen("fxclog.txt", "r"); int n = 0; char b[512]; *ms = 0; if (!f) return 0; while (fgets(b, sizeof b, f)) { if (n++ >= from) { int k; char t[32], e[32]; unsigned fl; unsigned long len; double m; if (sscanf(b, "%d\t%31s\t%31s\t%x\t%lu\t%lf", &k, t, e, &fl, &len, &m) == 6) *ms += m; } } fclose(f); return n; }
static int isSampler(GLenum t) { return (t >= 0x8B5D && t <= 0x8B62) || t == 0x8DC1 || t == 0x8DC4 || t == 0x8DC5 || (t >= 0x8DC9 && t <= 0x8DD8) || t == 0x9108 || t == 0x910B; }
static char *slurp(const char *p) { FILE *f = fopen(p, "rb"); if (!f) return 0; fseek(f, 0, 2); long n = ftell(f); fseek(f, 0, 0); char *b = malloc(n + 1); fread(b, 1, n, f); b[n] = 0; fclose(f); return b; }
static double now(void) { LARGE_INTEGER c, q; QueryPerformanceCounter(&c); QueryPerformanceFrequency(&q); return (double)c.QuadPart * 1000.0 / q.QuadPart; }
#define L(h, n) *(void**)&n = (void*)GetProcAddress(h, #n); if (!n) { fprintf(stderr, "no %s\n", #n); return 2; }
static GLenum fmtOf(const char *s) {
  if (!strcmp(s, "rgba16f")) return 0x881A; if (!strcmp(s, "rgba32f")) return 0x8814; if (!strcmp(s, "r32f")) return 0x822E; if (!strcmp(s, "rgba8")) return 0x8058;
  if (!strcmp(s, "rgba32ui")) return 0x8D70; if (!strcmp(s, "r8")) return 0x8229; if (!strcmp(s, "rg16f")) return 0x822F; return 0;
}
int main(int argc, char **argv) {
  if (argc < 2) { fprintf(stderr, "usage: draw-time list.txt\n"); return 1; }
  HMODULE e = LoadLibraryA("libEGL.dll"), g = LoadLibraryA("libGLESv2.dll"); if (!e || !g) { fprintf(stderr, "load fail %lu\n", GetLastError()); return 2; }
  L(e, eglInitialize) L(e, eglChooseConfig) L(e, eglCreatePbufferSurface) L(e, eglCreateContext) L(e, eglMakeCurrent) L(e, eglGetError) L(e, eglGetProcAddress)
  *(void**)&eglGetPlatformDisplayEXT = eglGetProcAddress("eglGetPlatformDisplayEXT");
  L(g, glCreateShader) L(g, glShaderSource) L(g, glCompileShader) L(g, glCreateProgram) L(g, glAttachShader) L(g, glLinkProgram) L(g, glGetProgramiv) L(g, glGetShaderiv)
  L(g, glGetProgramInfoLog) L(g, glGetShaderInfoLog) L(g, glUseProgram) L(g, glDrawArrays) L(g, glFinish) L(g, glGenFramebuffers) L(g, glBindFramebuffer) L(g, glGenTextures)
  L(g, glBindTexture) L(g, glTexStorage2D) L(g, glFramebufferTexture2D) L(g, glDrawBuffers) L(g, glGetError) L(g, glGenRenderbuffers) L(g, glBindRenderbuffer) L(g, glRenderbufferStorage)
  L(g, glFramebufferRenderbuffer) L(g, glGenBuffers) L(g, glBindBuffer) L(g, glBufferData) L(g, glBindBufferBase) L(g, glViewport) L(g, glGenVertexArrays) L(g, glBindVertexArray) L(g, glGetActiveUniform) L(g, glGetUniformLocation) L(g, glUniform1i)
  const char *dt = getenv("ANGLE_DEVICE"); int warp = dt && !strcmp(dt, "warp");
  EGLint da[] = { 0x3203, 0x3208, 0x3209, warp ? 0x320B : 0x320A, 0x3038 };
  EGLDisplay d = eglGetPlatformDisplayEXT(0x3202, (void*)0, da); EGLint ma, mi;
  if (!eglInitialize(d, &ma, &mi)) { fprintf(stderr, "eglInitialize failed 0x%x\n", eglGetError()); return 3; }
  EGLint ca[] = { 0x3024, 8, 0x3023, 8, 0x3022, 8, 0x3021, 8, 0x3040, 0x40, 0x3033, 1, 0x3038 }; EGLConfig cfg; EGLint nc;
  if (!eglChooseConfig(d, ca, &cfg, 1, &nc) || !nc) { fprintf(stderr, "no config 0x%x\n", eglGetError()); return 3; }
  EGLint sa[] = { 0x3057, 16, 0x3056, 16, 0x3038 }; EGLSurface s = eglCreatePbufferSurface(d, cfg, sa);
  EGLint xa[] = { 0x3098, 3, 0x3038 }; EGLContext c = eglCreateContext(d, cfg, 0, xa);
  if (!c || !eglMakeCurrent(d, s, s, c)) { fprintf(stderr, "context failed 0x%x\n", eglGetError()); return 3; }
  // (every uniform block binding backed by a zeroed buffer, and an empty vertex array: the draw is valid whatever the program declares)
  GLuint ub; glGenBuffers(1, &ub); glBindBuffer(0x8A11, ub); void *zero = calloc(1, 65536); glBufferData(0x8A11, 65536, zero, 0x88E4);
  for (int i = 0; i < 24; i++) glBindBufferBase(0x8A11, i, ub);
  GLuint vao; glGenVertexArrays(1, &vao); glBindVertexArray(vao);
  GLuint rb; glGenRenderbuffers(1, &rb); glBindRenderbuffer(0x8D41, rb); glRenderbufferStorage(0x8D41, 0x8CAC, 64, 64);
  char *list = slurp(argv[1]); if (!list) return 4;
  for (char *line = strtok(list, "\r\n"); line; line = strtok(0, "\r\n")) {
    char *t1 = strchr(line, '\t'); if (!t1) continue; *t1 = 0; char *t2 = strchr(t1 + 1, '\t'); if (!t2) continue; *t2 = 0; char *t3 = strchr(t2 + 1, '\t'); if (!t3) continue; *t3 = 0;
    char *vs = slurp(t1 + 1), *fs = slurp(t2 + 1); if (!vs || !fs) { printf("%s\tMISSING\n", line); fflush(stdout); continue; }
    GLuint fb; glGenFramebuffers(1, &fb); glBindFramebuffer(0x8D40, fb); GLenum bufs[8]; int nb = 0; char fl[256]; strncpy(fl, t3 + 1, 255); fl[255] = 0;
    for (char *f = fl, *nx; f && *f && nb < 8; f = nx) { nx = strchr(f, ','); if (nx) *nx++ = 0; // (no strtok: the list's own loop uses it)
      GLenum fmt = fmtOf(f); if (!fmt) { bufs[nb++] = 0; continue; } // ("none": an attachment point left empty, drawn NONE)
      GLuint t; glGenTextures(1, &t); glBindTexture(0x0DE1, t); glTexStorage2D(0x0DE1, 1, fmt, 64, 64); glFramebufferTexture2D(0x8D40, 0x8CE0 + nb, 0x0DE1, t, 0); bufs[nb] = 0x8CE0 + nb; nb++;
    }
    glFramebufferRenderbuffer(0x8D40, 0x8D00, 0x8D41, rb); glDrawBuffers(nb, bufs); glViewport(0, 0, 64, 64);
    while (glGetError()) {}
    GLuint v = glCreateShader(0x8B31), f = glCreateShader(0x8B30); const char *pv = vs, *pf = fs;
    glShaderSource(v, 1, &pv, 0); glShaderSource(f, 1, &pf, 0); glCompileShader(v); glCompileShader(f);
    GLuint p = glCreateProgram(); glAttachShader(p, v); glAttachShader(p, f); double t0 = now(); glLinkProgram(p); GLint ok = 0; glGetProgramiv(p, 0x8B82, &ok); double tl = now();
    if (!ok) { char log[4096]; glGetProgramInfoLog(p, sizeof log, 0, log); fprintf(stderr, "[%s] %s\n", line, log); glGetShaderInfoLog(f, sizeof log, 0, log); fprintf(stderr, "fs: %s\n", log); printf("%s\t%.0f\t0\t0\tFAIL\t0\n", line, tl - t0); fflush(stdout); continue; }
    glUseProgram(p);
    { GLint nu = 0, unit = 0; glGetProgramiv(p, 0x8B86, &nu); for (GLint i = 0; i < nu; i++) { char nm[256]; GLint sz; GLenum ty; glGetActiveUniform(p, i, 255, 0, &sz, &ty, nm); if (isSampler(ty)) { GLint l = glGetUniformLocation(p, nm); for (GLint k = 0; k < sz; k++) glUniform1i(l + k, unit++); } } } // (each sampler a unit of its own: two types on one unit fail the draw)
    double m0; int n0 = fxcLines(&m0, 0);
    double d0 = now(); glDrawArrays(4, 0, 3); glFinish(); double d1 = now(); glDrawArrays(4, 0, 3); glFinish(); double d2 = now();
    GLenum err = glGetError(); double fm; int n1 = fxcLines(&fm, n0);
    printf("%s\t%.0f\t%.0f\t%.0f\tok\t0x%x\tfxc-in-draw %d %.0f ms\n", line, tl - t0, d1 - d0, d2 - d1, err, n1 - n0, fm); fflush(stdout);
    free(vs); free(fs);
  }
  return 0;
}
