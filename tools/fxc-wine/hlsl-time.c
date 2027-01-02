// hlsl-time.exe file.hlsl target [flags hex]: D3DCompile one HLSL file, print ms and the DXBC size
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
static double cpuMs(void) { FILETIME a, b, k, u; GetProcessTimes(GetCurrentProcess(), &a, &b, &k, &u); ULARGE_INTEGER K, U; K.LowPart = k.dwLowDateTime; K.HighPart = k.dwHighDateTime; U.LowPart = u.dwLowDateTime; U.HighPart = u.dwHighDateTime; return (double)(K.QuadPart + U.QuadPart) / 10000.0; }
typedef struct IBlob { struct { void *qi, *ar; ULONG (__stdcall *rel)(void*); void *(__stdcall *ptr)(void*); SIZE_T (__stdcall *size)(void*); } *v; } IBlob;
typedef long (__stdcall *PD3DCompile)(const void*, SIZE_T, const char*, const void*, void*, const char*, const char*, UINT, UINT, IBlob**, IBlob**);
int main(int argc, char **argv) {
  if (argc < 3) return 1;
  HMODULE h = LoadLibraryA(getenv("FXC_DLL") && *getenv("FXC_DLL") ? getenv("FXC_DLL") : "d3dcompiler_real.dll"); PD3DCompile c = (PD3DCompile)GetProcAddress(h, "D3DCompile"); if (!c) { printf("no compiler\n"); return 2; }
  FILE *f = fopen(argv[1], "rb"); if (!f) { printf("no file\n"); return 3; } fseek(f, 0, 2); long n = ftell(f); fseek(f, 0, 0); char *b = malloc(n); fread(b, 1, n, f); fclose(f);
  UINT fl = argc > 3 ? strtoul(argv[3], 0, 16) : 0xc000;
  LARGE_INTEGER a, z, q; QueryPerformanceFrequency(&q); double c0 = cpuMs(); QueryPerformanceCounter(&a);
  IBlob *code = 0, *err = 0; long r = c(b, n, "x", 0, 0, "main", argv[2], fl, 0, &code, &err);
  QueryPerformanceCounter(&z); double c1 = cpuMs();
  printf("%s\t%.0f ms\tcpu %.0f ms\thr 0x%lx\tdxbc %lu\n", argv[1], (double)(z.QuadPart - a.QuadPart) * 1000.0 / q.QuadPart, c1 - c0, r, code ? (unsigned long)code->v->size(code) : 0);
  if (err) { fwrite(err->v->ptr(err), 1, err->v->size(err) > 3000 ? 3000 : err->v->size(err), stdout); printf("\n"); }
  if (code && argc > 4) { FILE *o = fopen(argv[4], "wb"); fwrite(code->v->ptr(code), 1, code->v->size(code), o); fclose(o); }
  if (code && getenv("FXC_DISASM") && *getenv("FXC_DISASM")) {
    typedef long (__stdcall *PDis)(const void*, SIZE_T, UINT, const char*, IBlob**); PDis dis = (PDis)GetProcAddress(h, "D3DDisassemble"); IBlob *t = 0;
    if (dis && !dis(code->v->ptr(code), code->v->size(code), 0, 0, &t) && t) { FILE *o = fopen(getenv("FXC_DISASM"), "wb"); fwrite(t->v->ptr(t), 1, t->v->size(t) - 1, o); fclose(o); }
  }
  return 0;
}
