package dev.rokbot.nativeapp;

import org.junit.Test;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

public class TailcatLongBackgroundTest {

    @Test
    public void longBackgroundForegroundReturn_alwaysFiresOnRecoveredWhenHealthy() {
        AtomicLong clock = new AtomicLong(1_000L);
        List<Runnable> immediateTasks = new ArrayList<>();
        AtomicInteger recoveredCount = new AtomicInteger(0);

        TailcatReconnectStateMachine sm = new TailcatReconnectStateMachine(
                clock::get,
                (delayMs, task) -> {
                    if (delayMs == 0L) {
                        immediateTasks.add(task);
                    }
                    return () -> {};
                },
                new TailcatReconnectStateMachine.Actions() {
                    @Override public boolean isPaired() { return true; }
                    @Override public boolean isTailcatEnabled() { return true; }
                    @Override public boolean hasActiveInternet() { return true; }
                    @Override public TailcatReconnectStateMachine.ProbeOutcome probeAndRecover() {
                        return new TailcatReconnectStateMachine.ProbeOutcome(true, false, "http://127.0.0.1:41234", false);
                    }
                    @Override public void onRecovered(boolean restarted, String localUrl, boolean portChanged) {
                        recoveredCount.incrementAndGet();
                    }
                    @Override public void onDirectNetworkRestored() {}
                    @Override public void onNetworkAvailabilityChanged(boolean hasInternet) {}
                }
        );

        // Initial foreground probe marks tunnel HEALTHY.
        sm.onAppForeground();
        drainImmediate(immediateTasks);
        assertEquals(0, recoveredCount.get());

        // Enter background for >= 30s, then resume foreground.
        sm.onAppBackground();
        clock.addAndGet(TailcatReconnectStateMachine.LONG_BACKGROUND_THRESHOLD_MS + 5_000L);
        sm.onAppForeground();
        drainImmediate(immediateTasks);

        assertEquals(1, recoveredCount.get());
        assertTrue(TailcatReconnectStateMachine.backoffDelayMs(0) <= 500L);
    }

    private static void drainImmediate(List<Runnable> tasks) {
        while (!tasks.isEmpty()) {
            Runnable r = tasks.remove(0);
            r.run();
        }
    }
}
