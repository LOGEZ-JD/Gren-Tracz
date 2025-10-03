// src/Components/LiveTracker.jsx
import React, { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { haversineDistance, detectModeFromSpeed, computeEmissions } from "../utils/footprint";
import { io } from "socket.io-client";

/**
 * LiveTracker (updated)
 *
 * - Recomputes final distance/duration/avgSpeed on Stop from recorded points.
 * - Computes kgCO2 and cost via computeEmissions(distanceMeters, mode).
 * - Emits `live:stop` containing final snapshot to backend socket (server persists to Firebase).
 *
 * Props:
 * - initialMode: "car"|"public"|"motorcycle"|"bike"|"walk"
 * - onApplyLive(snapshot) optional: called when snapshot is applied to parent (GreenTracker)
 */

const SOCKET_URL = process.env.REACT_APP_SOCKET_URL || "http://localhost:4000";
const EMIT_INTERVAL_MS = 4000; // throttle
const EMIT_DISTANCE_THRESHOLD = 25;

function formatTime(sec) {
  const s = Math.floor(sec % 60).toString().padStart(2, "0");
  const m = Math.floor((sec / 60) % 60).toString().padStart(2, "0");
  const h = Math.floor(sec / 3600).toString();
  return (h !== "0" ? `${h}:` : "") + `${m}:${s}`;
}

export default function LiveTracker({ initialMode = "car", onApplyLive }) {
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [mode, setMode] = useState(initialMode);
  const [points, setPoints] = useState([]); // {lat, lon, ts}
  const [distanceMeters, setDistanceMeters] = useState(0);
  const [startTs, setStartTs] = useState(null);
  const [pauseOffsetSec, setPauseOffsetSec] = useState(0);
  const [lastTick, setLastTick] = useState(null);
  const [toast, setToast] = useState(null);
  const [socketConnected, setSocketConnected] = useState(false);

  const watchIdRef = useRef(null);
  const timerRef = useRef(null);
  const socketRef = useRef(null);
  const lastEmitRef = useRef(0);
  const lastEmitDistanceRef = useRef(0);

  // derived (live)
  const durationSec = startTs ? Math.max(0, Math.floor(((lastTick ?? Date.now()) - startTs) / 1000) - pauseOffsetSec) : 0;
  const avgSpeed = durationSec > 0 ? distanceMeters / durationSec : 0; // m/s

  // emissions & cost from distance computed incrementally
  const emissions = computeEmissions(distanceMeters, mode || initialMode);
  const sessionKm = emissions.km;
  const kgCO2 = emissions.kg;
  const cost = emissions.cost;

  // initialize socket.io
  useEffect(() => {
    socketRef.current = io(SOCKET_URL, { transports: ["websocket"], autoConnect: true });
    socketRef.current.on("connect", () => setSocketConnected(true));
    socketRef.current.on("disconnect", () => setSocketConnected(false));
    socketRef.current.on("connect_error", (err) => console.warn("Socket connect_error:", err.message));
    return () => {
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, []);

  // helper to throttle emissions of live:update
  function emitLiveUpdate(payload) {
    try {
      const now = Date.now();
      const last = lastEmitRef.current || 0;
      const lastDist = lastEmitDistanceRef.current || 0;
      const moved = (payload.totalDistanceMeters || 0) - lastDist;
      if (now - last < EMIT_INTERVAL_MS && Math.abs(moved) < EMIT_DISTANCE_THRESHOLD) return;
      lastEmitRef.current = now;
      lastEmitDistanceRef.current = payload.totalDistanceMeters || lastDist;
      socketRef.current?.emit?.("live:update", payload);
    } catch (e) {
      // ignore
    }
  }

  // start live tracking
  function start() {
    if (!("geolocation" in navigator)) {
      setToast("Geolocation not supported");
      setTimeout(() => setToast(null), 3000);
      return;
    }

    setPoints([]);
    setDistanceMeters(0);
    setStartTs(Date.now());
    setPauseOffsetSec(0);
    setLastTick(Date.now());
    setRunning(true);
    setPaused(false);

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const ts = Date.now();

        setPoints((prev) => {
          const next = [...prev, { lat, lon, ts }];
          if (prev.length > 0) {
            const prevPt = prev[prev.length - 1];
            const d = haversineDistance(prevPt.lat, prevPt.lon, lat, lon);
            // filter tiny jitter
            if (d >= 0.5) {
              setDistanceMeters((dm) => {
                const newDist = dm + d;
                // infer instant speed (m/s)
                const dt = Math.max(0.5, (ts - prevPt.ts) / 1000);
                const instSpeed = d / dt;
                const inferred = detectModeFromSpeed(instSpeed);
                emitLiveUpdate({
                  lat, lon, ts,
                  stepDistance: d,
                  totalDistanceMeters: newDist,
                  inferredMode: inferred,
                  kgCO2: computeEmissions(newDist, mode).kg,
                  cost: computeEmissions(newDist, mode).cost,
                });
                return newDist;
              });
            }
          }
          return next;
        });

        setLastTick(ts);
      },
      (err) => {
        console.warn("geolocation error", err);
        setToast("Location permission unavailable");
        setTimeout(() => setToast(null), 3000);
        stop(); // stop gracefully
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 }
    );

    timerRef.current = setInterval(() => setLastTick(Date.now()), 1000);
  }

  function pause() {
    if (!running) return;
    setPaused(true);
    if (startTs) {
      const elapsed = Math.floor((Date.now() - startTs) / 1000) - pauseOffsetSec;
      setPauseOffsetSec((p) => p + Math.max(0, elapsed));
    }
    if (watchIdRef.current != null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
  }

  function resume() {
    if (!running) return;
    setPaused(false);
    if (watchIdRef.current == null) {
      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          const ts = Date.now();
          setPoints((prev) => {
            const next = [...prev, { lat, lon, ts }];
            if (prev.length > 0) {
              const prevPt = prev[prev.length - 1];
              const d = haversineDistance(prevPt.lat, prevPt.lon, lat, lon);
              if (d >= 0.5) {
                setDistanceMeters((dm) => {
                  const newDist = dm + d;
                  emitLiveUpdate({
                    lat, lon, ts,
                    stepDistance: d,
                    totalDistanceMeters: newDist,
                    kgCO2: computeEmissions(newDist, mode).kg,
                    cost: computeEmissions(newDist, mode).cost,
                  });
                  return newDist;
                });
              }
            }
            return next;
          });
          setLastTick(ts);
        },
        (err) => {
          console.warn("geolocation error", err);
          setToast("Location permission unavailable");
          setTimeout(() => setToast(null), 3000);
          stop();
        },
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 }
      );
    }
    if (!timerRef.current) timerRef.current = setInterval(() => setLastTick(Date.now()), 1000);
  }

  // compute total distance from points (pairwise haversine)
  function recomputeDistanceFromPoints(pts) {
    if (!Array.isArray(pts) || pts.length < 2) return 0;
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      total += haversineDistance(pts[i-1].lat, pts[i-1].lon, pts[i].lat, pts[i].lon);
    }
    return total;
  }

  // Stop: finalize snapshot & send to server (socket->server->firebase)
  function stop() {
    setRunning(false);
    setPaused(false);

    if (watchIdRef.current != null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    // recompute clean final distance from points to be safe
    const finalDistanceMeters = recomputeDistanceFromPoints(points.length ? points : []);
    const stoppedAt = Date.now();
    const startedAt = startTs || stoppedAt;
    const rawDurationSec = Math.max(0, Math.floor((stoppedAt - startedAt) / 1000) - pauseOffsetSec);
    const finalAvgSpeed = rawDurationSec > 0 ? finalDistanceMeters / rawDurationSec : 0; // m/s

    // compute emissions & cost
    const finalEmissions = computeEmissions(finalDistanceMeters, mode);
    const snapshot = {
      userId: null,
      startedAt,
      stoppedAt,
      distanceMeters: Number(finalDistanceMeters.toFixed(3)),
      durationSec: rawDurationSec,
      avgSpeed: Number(finalAvgSpeed.toFixed(3)),
      mode,
      kgCO2: Number(finalEmissions.kg.toFixed(4)),
      cost: Number(finalEmissions.cost.toFixed(2)),
      points: (points || []).slice(-2000),
    };

    // emit to server (socket) for persistence
    try {
      socketRef.current?.emit?.("live:stop", snapshot);
      socketRef.current?.once?.("live:stop:ack", (ack) => {
        if (ack?.ok) {
          setToast("Snapshot saved to server");
          setTimeout(() => setToast(null), 2000);
        } else {
          setToast("Saved locally (server error)");
          setTimeout(() => setToast(null), 2000);
        }
      });
    } catch (e) {
      console.warn("Socket emit failed", e);
    }

    // persist locally (history key used by GreenTracker)
    try {
      const key = "gt_history_v1";
      const raw = localStorage.getItem(key);
      const arr = raw ? JSON.parse(raw) : [];
      arr.unshift({
        date: new Date().toISOString(),
        inputs: {}, // not mapping live->inputs here; parent can map on apply
        report: {
          totalKgCO2: snapshot.kgCO2,
          totalCost: snapshot.cost,
          note: "live snapshot",
        },
        live: snapshot,
      });
      localStorage.setItem(key, JSON.stringify(arr.slice(0, 200)));
    } catch (e) {
      console.warn("Failed to persist live snapshot locally", e);
    }

    // auto-apply to parent if provided
    try {
      if (typeof onApplyLive === "function") {
        onApplyLive(snapshot);
      }
      setToast("Snapshot saved & applied");
      setTimeout(() => setToast(null), 2000);
    } catch (e) {
      console.error("onApplyLive error", e);
      setToast("Snapshot saved (apply failed)");
      setTimeout(() => setToast(null), 2500);
    }
  }

  // Manual apply while running
  function applyLiveNow() {
    const finalDistMeters = recomputeDistanceFromPoints(points);
    const now = Date.now();
    const currentDuration = startTs ? Math.max(0, Math.floor((now - startTs) / 1000) - pauseOffsetSec) : 0;
    const currentAvgSpeed = currentDuration > 0 ? finalDistMeters / currentDuration : 0;
    const currentEmissions = computeEmissions(finalDistMeters, mode);
    const snapshot = {
      distanceMeters: Number(finalDistMeters.toFixed(3)),
      durationSec: currentDuration,
      avgSpeed: Number(currentAvgSpeed.toFixed(3)),
      mode,
      kgCO2: Number(currentEmissions.kg.toFixed(4)),
      cost: Number(currentEmissions.cost.toFixed(2)),
      points,
    };
    if (typeof onApplyLive === "function") {
      onApplyLive(snapshot);
      setToast("Live snapshot applied");
      setTimeout(() => setToast(null), 2000);
    }
  }

  // cleanup
  useEffect(() => {
    return () => {
      if (watchIdRef.current) navigator.geolocation.clearWatch(watchIdRef.current);
      if (timerRef.current) clearInterval(timerRef.current);
      socketRef.current?.disconnect?.();
    };
  }, []);

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">Live Tracker</h3>
          <div className="text-xs text-slate-500">Automatically captures movement using device GPS (browser will request permission).</div>
        </div>

        <div className="flex items-center gap-2">
          <div className={`px-2 py-1 rounded text-xs ${socketConnected ? "bg-emerald-400 text-slate-900" : "bg-amber-400 text-slate-900"}`}>
            {socketConnected ? "Live" : "Offline"}
          </div>

          <select value={mode} onChange={(e) => setMode(e.target.value)} className="px-3 py-1 rounded border bg-white/90" title="Choose transport mode">
            <option value="car">Car</option>
            <option value="motorcycle">Motorcycle</option>
            <option value="public">Public Transport</option>
            <option value="bike">Bike</option>
            <option value="walk">Walk</option>
          </select>

          {!running && <button onClick={start} className="px-3 py-1 rounded bg-emerald-500 text-white">Start</button>}
          {running && !paused && <button onClick={pause} className="px-3 py-1 rounded bg-yellow-500 text-white">Pause</button>}
          {running && paused && <button onClick={resume} className="px-3 py-1 rounded bg-emerald-400 text-white">Resume</button>}
          {running && <button onClick={stop} className="px-3 py-1 rounded bg-rose-500 text-white">Stop</button>}
          {running && <button onClick={applyLiveNow} className="px-3 py-1 rounded bg-sky-600 text-white">Apply live to tracker</button>}
        </div>
      </div>

      <div className="mt-3 p-3 rounded-lg bg-white/6 border border-white/8">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div>
            <div className="text-xs text-slate-200">Distance</div>
            <div className="text-lg font-semibold">{sessionKm.toFixed(3)} km</div>
          </div>
          <div>
            <div className="text-xs text-slate-200">Duration</div>
            <div className="text-lg font-semibold">{formatTime(durationSec)}</div>
          </div>
          <div>
            <div className="text-xs text-slate-200">Avg speed</div>
            <div className="text-lg font-semibold">{(avgSpeed * 3.6).toFixed(2)} km/h</div>
          </div>
          <div>
            <div className="text-xs text-slate-200">Est. CO₂</div>
            <div className="text-lg font-semibold">{kgCO2.toFixed(3)} kg</div>
            <div className="text-xs text-slate-400">Est. cost: ₹{cost.toFixed(2)}</div>
          </div>
        </div>

        <div className="mt-3 text-xs text-slate-400">Points recorded: {points.length}</div>

        {points.length > 0 && (
          <div className="mt-3 p-2 bg-white/5 rounded text-xs text-slate-300">
            First: {points[0].lat.toFixed(4)},{points[0].lon.toFixed(4)} → Last: {points[points.length-1].lat.toFixed(4)},{points[points.length-1].lon.toFixed(4)}
          </div>
        )}
      </div>

      <AnimatePresence>
        {toast && (
          <motion.div initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 10, opacity: 0 }} transition={{ duration: 0.18 }} className="fixed right-6 bottom-6 bg-emerald-600 text-white px-4 py-2 rounded shadow-lg z-50 flex items-center gap-2">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414L8.414 15 4.293 10.879a1 1 0 011.414-1.414L8.414 12.172l7.879-7.879a1 1 0 011.414 0z" clipRule="evenodd" /></svg>
            <div className="font-medium">{toast}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
