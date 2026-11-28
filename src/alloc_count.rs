//! The `alloc-count` build of the binary (not of the library): a global allocator that counts calls into the
//! allocator the image uses (mimalloc, on every target), for the benchmark's allocations-per-request figure (bench/README.md).
//! Built only with `--features alloc-count`; a default build compiles none of this, so it costs nothing there.
//!
//! `SIGUSR1` prints the counters since start on stderr as one line, `alloc-count allocs=<n> reallocs=<n> deallocs=<n>
//! bytes=<n>`; the benchmark reads it before and after its measured window and divides the difference by the requests.
//!
//! Under Callgrind (CI's performance gate, `bench/gate.py`), the same signal first dumps Callgrind's counters since the
//! last dump and zeroes them, then prints the line: the instructions of the window between two signals are one dump.
//! Outside Valgrind that request is a few no-op instructions. (Turning Callgrind's instrumentation on from here instead,
//! after an uninstrumented start, trips Valgrind 3.19's assertion `sigNum == vgCallgrind_current_state.sig` now and
//! then: the signal's handler ran uninstrumented on another thread.)

use std::alloc::{GlobalAlloc, Layout};
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};

// The image's allocator on every target, so that the counts, and under Callgrind the instructions, are the image's.
// glibc's malloc, which a glibc build would otherwise use, also varies its own cost from run to run by several percent
// on one row (the arena a thread takes, consolidation).
type Inner = mimalloc::MiMalloc;
const INNER: Inner = mimalloc::MiMalloc;

static ALLOCS: AtomicU64 = AtomicU64::new(0);
static REALLOCS: AtomicU64 = AtomicU64::new(0);
static DEALLOCS: AtomicU64 = AtomicU64::new(0);
static BYTES: AtomicU64 = AtomicU64::new(0);

/// The counting wrapper around the binary's usual allocator.
pub struct Counting;

// SAFETY: every method forwards to the inner allocator with the caller's arguments unchanged; the counters are atomics
// that never allocate.
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        ALLOCS.fetch_add(1, Relaxed);
        BYTES.fetch_add(layout.size() as u64, Relaxed);
        // SAFETY: the caller's contract for `alloc`, passed on unchanged
        unsafe { INNER.alloc(layout) }
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        ALLOCS.fetch_add(1, Relaxed);
        BYTES.fetch_add(layout.size() as u64, Relaxed);
        // SAFETY: the caller's contract for `alloc_zeroed`, passed on unchanged
        unsafe { INNER.alloc_zeroed(layout) }
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        REALLOCS.fetch_add(1, Relaxed);
        BYTES.fetch_add(new_size as u64, Relaxed);
        // SAFETY: the caller's contract for `realloc`, passed on unchanged
        unsafe { INNER.realloc(ptr, layout, new_size) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        DEALLOCS.fetch_add(1, Relaxed);
        // SAFETY: the caller's contract for `dealloc`, passed on unchanged
        unsafe { INNER.dealloc(ptr, layout) }
    }
}

/// Prints the counters on stderr at every `SIGUSR1`. Called inside the runtime.
pub fn report_on_sigusr1() {
    use tokio::signal::unix::{SignalKind, signal};
    let Ok(mut usr1) = signal(SignalKind::user_defined1()) else { return };
    tokio::spawn(async move {
        while usr1.recv().await.is_some() {
            callgrind::request(callgrind::DUMP_STATS);
            eprintln!(
                "alloc-count allocs={} reallocs={} deallocs={} bytes={}",
                ALLOCS.load(Relaxed),
                REALLOCS.load(Relaxed),
                DEALLOCS.load(Relaxed),
                BYTES.load(Relaxed)
            );
        }
    });
}

/// Valgrind's client request (`valgrind.h`'s `VALGRIND_DO_CLIENT_REQUEST_EXPR`) for the Callgrind request the gate
/// uses. The magic sequence rotates a register by a multiple of 64 bits, so it changes nothing natively; Valgrind
/// recognises it and answers the request.
mod callgrind {
    /// `VG_USERREQ_TOOL_BASE('C','T')`: `CALLGRIND_DUMP_STATS`, which dumps the counters and zeroes them.
    pub const DUMP_STATS: u64 = (b'C' as u64) << 24 | (b'T' as u64) << 16;

    /// Sends `request` with no arguments; its answer is not used.
    #[inline(never)]
    pub fn request(request: u64) {
        let args: [u64; 6] = [request, 0, 0, 0, 0, 0];
        #[cfg(target_arch = "x86_64")]
        // SAFETY: the four rotations of rdi add up to 128 bits and `xchg rbx, rbx` swaps a register with itself, so
        // natively no register or memory changes; under Valgrind the request reads `args` (live for the whole asm
        // block, pointed to by rax) and writes its answer to rdx, declared as clobbered.
        unsafe {
            std::arch::asm!(
                "rol rdi, 3", "rol rdi, 13", "rol rdi, 61", "rol rdi, 51", "xchg rbx, rbx",
                in("rax") args.as_ptr(), inout("rdx") 0u64 => _, options(nostack),
            );
        }
        #[cfg(target_arch = "aarch64")]
        // SAFETY: the four rotations of x12 add up to 128 bits and `orr x10, x10, x10` is a move to itself, so natively
        // no register or memory changes; under Valgrind the request reads `args` (live for the whole asm block, pointed
        // to by x4) and writes its answer to x3, declared as clobbered.
        unsafe {
            std::arch::asm!(
                "ror x12, x12, #3", "ror x12, x12, #13", "ror x12, x12, #51", "ror x12, x12, #61", "orr x10, x10, x10",
                in("x4") args.as_ptr(), inout("x3") 0u64 => _, options(nostack),
            );
        }
        #[cfg(not(any(target_arch = "x86_64", target_arch = "aarch64")))]
        let _ = args;
    }
}
