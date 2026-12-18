//! `OpenRecordedStreams`: the streamed forwards being recorded that have not yet ended, kept only under
//! `recordOpenStreamsOnStop`, so a stop can end each as complete and record it rather than lose it.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use tokio::sync::{oneshot, watch};

/// The longest a stop waits for the open streams to be recorded (`OpenRecordedStreams.STOP_WAIT_MILLIS`).
pub const STOP_WAIT: Duration = Duration::from_millis(5_000);

struct Entry {
    /// Taken once the stream has been told to end.
    stop: Option<oneshot::Sender<()>>,
    recorded: watch::Receiver<bool>,
}

#[derive(Default)]
struct Inner {
    open: HashMap<u64, Entry>,
    next: u64,
    stopping: bool,
    /// What is left of the one wait budget every stop call shares, set by the first.
    remaining: Duration,
    /// The streams already counted as not recorded, so each is reported once.
    reported: HashSet<u64>,
}

#[derive(Default)]
pub struct OpenStreams {
    inner: Mutex<Inner>,
}

/// A stream kept open for a stop to end; dropped once the stream has been recorded.
pub struct OpenStream {
    registry: Arc<OpenStreams>,
    id: u64,
    recorded: watch::Sender<bool>,
}

impl Drop for OpenStream {
    fn drop(&mut self) {
        self.registry.inner.lock().open.remove(&self.id);
        self.recorded.send_replace(true);
    }
}

impl OpenStreams {
    /// Keeps a stream until its [`OpenStream`] is dropped; the receiver fires when a stop wants it ended (at once,
    /// for a stream that starts once a stop has begun, so it cannot hold the stop open and then be lost).
    pub fn track(self: &Arc<Self>) -> (OpenStream, oneshot::Receiver<()>) {
        let (stop_tx, stop_rx) = oneshot::channel();
        let (recorded_tx, recorded_rx) = watch::channel(false);
        let mut inner = self.inner.lock();
        let id = inner.next;
        inner.next += 1;
        let stop = if inner.stopping {
            let _ = stop_tx.send(());
            None
        } else {
            Some(stop_tx)
        };
        inner.open.insert(id, Entry { stop, recorded: recorded_rx });
        drop(inner);
        (OpenStream { registry: self.clone(), id, recorded: recorded_tx }, stop_rx)
    }

    /// Ends every open stream and waits until each has been recorded. A stop may call this more than once: the wait
    /// is one budget, set by the first call from `timeout`, so a stuck stream holds the stop for at most that long
    /// in total. Returns how many streams were not recorded in time and not already counted by an earlier call.
    pub async fn complete_all_on_stop(&self, timeout: Duration) -> usize {
        let (waits, budget) = {
            let mut inner = self.inner.lock();
            if !inner.stopping {
                inner.stopping = true;
                inner.remaining = timeout;
            }
            let mut waits = Vec::with_capacity(inner.open.len());
            for (&id, entry) in inner.open.iter_mut() {
                if let Some(stop) = entry.stop.take() {
                    let _ = stop.send(());
                }
                waits.push((id, entry.recorded.clone()));
            }
            (waits, inner.remaining)
        };
        if waits.is_empty() {
            return 0;
        }
        if !budget.is_zero() {
            let started = Instant::now();
            let all = futures_util::future::join_all(waits.iter().cloned().map(|(_, mut recorded)| async move {
                let _ = recorded.wait_for(|done| *done).await;
            }));
            let _ = tokio::time::timeout(budget, all).await;
            let mut inner = self.inner.lock();
            inner.remaining = inner.remaining.saturating_sub(started.elapsed());
        }
        let mut inner = self.inner.lock();
        let mut not_recorded = 0;
        for (id, recorded) in &waits {
            if !*recorded.borrow() && inner.reported.insert(*id) {
                not_recorded += 1;
            }
        }
        not_recorded
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn ends_a_stream_and_waits_for_it_to_be_recorded() {
        let streams = Arc::new(OpenStreams::default());
        let (guard, stop) = streams.track();
        let recorder = tokio::spawn(async move {
            stop.await.unwrap();
            tokio::time::sleep(Duration::from_millis(20)).await;
            drop(guard);
        });
        assert_eq!(streams.complete_all_on_stop(Duration::from_secs(5)).await, 0);
        recorder.await.unwrap();
    }

    #[tokio::test]
    async fn a_stuck_stream_is_counted_once_and_the_budget_is_shared() {
        let streams = Arc::new(OpenStreams::default());
        let (_guard, _stop) = streams.track();
        let started = Instant::now();
        assert_eq!(streams.complete_all_on_stop(Duration::from_millis(100)).await, 1);
        // the second call has no budget left: it neither waits nor counts the same stream again
        assert_eq!(streams.complete_all_on_stop(Duration::from_millis(100)).await, 0);
        assert!(started.elapsed() < Duration::from_millis(400));
    }

    #[tokio::test]
    async fn a_stream_tracked_after_the_stop_began_is_ended_at_once() {
        let streams = Arc::new(OpenStreams::default());
        streams.complete_all_on_stop(Duration::from_millis(10)).await;
        let (_guard, stop) = streams.track();
        assert!(stop.await.is_ok());
    }
}
