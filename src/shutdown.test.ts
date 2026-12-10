import { EventEmitter } from "node:events";
import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { onShutdown, type ShutdownTarget } from "./shutdown.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("onShutdown", () => {
  it("lets an in-flight request finish and receive its response before exiting 0", async () => {
    const app = Fastify({ logger: false });
    let releaseRequest!: () => void;
    let requestArrived!: () => void;
    const arrived = new Promise<void>((resolve) => {
      requestArrived = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      releaseRequest = resolve;
    });

    let onCloseRan = false;
    app.addHook("onClose", () => {
      onCloseRan = true;
    });

    app.get("/slow", async () => {
      requestArrived();
      await gate;
      return { ok: true };
    });

    const address = await app.listen({ port: 0, host: "127.0.0.1" });
    const emitter = new EventEmitter();
    const exit = vi.fn();
    const handle = onShutdown(app, { exit, signals: emitter as unknown as ShutdownTarget });

    try {
      const responsePromise = fetch(`${address}/slow`);
      await arrived;

      // Start shutdown while /slow is still in flight.
      const shutdownPromise = handle.trigger("SIGTERM");
      // Release the in-flight handler so it can finish cleanly.
      releaseRequest();

      const res = await responsePromise;
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });

      await shutdownPromise;
      expect(onCloseRan).toBe(true);
      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(0);
    } finally {
      handle.detach();
    }
  });

  it("does not call app.close() twice when a second signal arrives during shutdown", async () => {
    let resolveClose!: () => void;
    const close = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveClose = resolve;
        }),
    );
    const log = { info: vi.fn(), error: vi.fn() };
    const emitter = new EventEmitter();
    const exit = vi.fn();

    const handle = onShutdown(
      { close, log } as unknown as Parameters<typeof onShutdown>[0],
      { exit, signals: emitter as unknown as ShutdownTarget },
    );

    try {
      emitter.emit("SIGTERM");
      emitter.emit("SIGINT");
      emitter.emit("SIGTERM");

      expect(close).toHaveBeenCalledTimes(1);

      resolveClose();
      await handle.trigger("SIGTERM");

      expect(close).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(0);
    } finally {
      handle.detach();
    }
  });

  it("forces exit with code 1 and logs if closing hangs past 10 seconds", async () => {
    vi.useFakeTimers();
    const close = vi.fn(() => new Promise<void>(() => {}));
    const log = { info: vi.fn(), error: vi.fn() };
    const emitter = new EventEmitter();
    const exit = vi.fn();

    const handle = onShutdown(
      { close, log } as unknown as Parameters<typeof onShutdown>[0],
      { exit, signals: emitter as unknown as ShutdownTarget },
    );

    try {
      const p = handle.trigger("SIGTERM");
      await vi.advanceTimersByTimeAsync(10_000);
      await p;

      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(1);
      expect(log.error).toHaveBeenCalledWith(
        expect.objectContaining({ signal: "SIGTERM", timeoutMs: 10_000 }),
        "shutdown timed out; forcing exit",
      );
    } finally {
      handle.detach();
    }
  });
});
