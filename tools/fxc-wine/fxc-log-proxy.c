// d3dcompiler_47 proxy: logs each D3DCompile (target, flags, ms) to fxclog.txt and optionally saves the source (FXC_SAVE dir); forwards to d3dcompiler_real.dll. FXC_FORCE_FLAGS (hex) ORs flags in, FXC_CLEAR_FLAGS clears.
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
typedef long (__stdcall *PD3DCompile)(const void*, SIZE_T, const char*, const void*, void*, const char*, const char*, UINT, UINT, void**, void**);
static HMODULE real; static PD3DCompile rc; static int n;
static FARPROC get(const char *name) { if (!real) real = LoadLibraryA("d3dcompiler_real.dll"); return GetProcAddress(real, name); }
long __stdcall D3DCompile(const void *src, SIZE_T len, const char *name, const void *defs, void *inc, const char *entry, const char *target, UINT f1, UINT f2, void **code, void **err) {
  if (!rc) rc = (PD3DCompile)get("D3DCompile");
  char *e = getenv("FXC_FORCE_FLAGS"); if (e) f1 |= strtoul(e, 0, 16); e = getenv("FXC_CLEAR_FLAGS"); if (e) f1 &= ~strtoul(e, 0, 16);
  LARGE_INTEGER a, b, q; QueryPerformanceFrequency(&q); QueryPerformanceCounter(&a);
  long r = rc(src, len, name, defs, inc, entry, target, f1, f2, code, err);
  QueryPerformanceCounter(&b); int k = n++;
  FILE *f = fopen("fxclog.txt", "a"); if (f) { fprintf(f, "%d\t%s\t%s\t0x%x\t%lu\t%.0f\t0x%lx\n", k, target, entry, f1, (unsigned long)len, (double)(b.QuadPart - a.QuadPart) * 1000.0 / q.QuadPart, r); fclose(f); }
  char *dir = getenv("FXC_SAVE"); if (dir && *dir) { char p[1024]; snprintf(p, sizeof p, "%s\\%04d_%s.hlsl", dir, k, target); FILE *g = fopen(p, "wb"); if (g) { fwrite(src, 1, len, g); fclose(g); } }
  return r;
}
