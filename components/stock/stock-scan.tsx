"use client";

import { Camera, SearchX } from "lucide-react";
import { Empty, ErrorNotice, ItemRow, Loading } from "@/components/stock/stock-ui";
import type { NumberedItem } from "@/lib/stock/numbers";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { StockShell } from "@/components/stock/stock-shell";

type Item = NumberedItem & { scannedLineId?: string | null; id: string; name: string; partNumber: string; qtyOnHand: number; location: string };

function itemHref(item: Item, next: string | null): string {
  const query = new URLSearchParams();
  if (next) query.set("do", next);
  if (item.scannedLineId) query.set("line", item.scannedLineId);
  const search = query.toString();
  return `/stock/items/${item.id}${search ? `?${search}` : ""}`;
}

export function StockScan() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next");
  const videoRef = useRef<HTMLVideoElement>(null);
  const [code, setCode] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState("");
  const [hint, setHint] = useState("Type the barcode, or use the camera if this phone has one.");
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraKey, setCameraKey] = useState(0);
  const [looking, setLooking] = useState(false);
  const [missing, setMissing] = useState(false);

  const lookup = useCallback(
    async (value: string) => {
      const trimmed = value.trim();
      if (!trimmed) {
        setError("Type a barcode or part number first.");
        return;
      }
      setLooking(true);
      setMissing(false);
      setError("");
      try {
        const response = await fetch(`/api/stock/scan?code=${encodeURIComponent(trimmed)}`, { cache: "no-store" });
        const body = await response.json();
        if (!response.ok) {
          setError(body.error || "Could not look up that barcode. Type it again or search by name.");
          return;
        }
        setError("");
        setItems(body.items ?? []);
        if ((body.items ?? []).length === 1) {
          router.push(itemHref(body.items[0], next));
        } else if ((body.items ?? []).length === 0) {
          setMissing(true);
        }
      } catch {
        setError("Could not look up that barcode. Check your signal and try again.");
      } finally {
        setLooking(false);
      }
    },
    [next, router],
  );

  useEffect(() => {
    let stop = false;
    let stream: MediaStream | null = null;
    let timer: number | null = null;
    async function start() {
      setCameraOn(false);
      if (!navigator.mediaDevices?.getUserMedia) {
        setHint("This phone cannot open the camera here. Type the barcode or search by name.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stop) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraOn(true);
        setHint("Point the camera at the barcode, or type the number.");
        const Detector = (window as unknown as { BarcodeDetector?: new (opts?: { formats: string[] }) => { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
        if (Detector && videoRef.current) {
          const detector = new Detector({ formats: ["ean_13", "ean_8", "code_128", "code_39", "upc_a", "upc_e", "qr_code"] });
          const tick = async () => {
            if (stop || !videoRef.current) return;
            try {
              const found = await detector.detect(videoRef.current);
              if (found[0]?.rawValue) {
                setCode(found[0].rawValue);
                await lookup(found[0].rawValue);
                return;
              }
            } catch {
              // Keep scanning.
            }
            timer = window.setTimeout(() => void tick(), 400);
          };
          void tick();
        } else {
          const { BrowserMultiFormatReader } = await import("@zxing/browser");
          const reader = new BrowserMultiFormatReader();
          if (!videoRef.current) return;
          // The reader reports the same code many times a second. Look up once per camera start.
          let handled = false;
          await reader.decodeFromVideoElement(videoRef.current, (result) => {
            if (result && !stop && !handled) {
              handled = true;
              const value = result.getText();
              setCode(value);
              void lookup(value);
            }
          });
        }
      } catch {
        setHint("Camera permission was blocked. Type the barcode or search by name.");
      }
    }
    void start();
    return () => {
      stop = true;
      if (timer) window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [cameraKey, lookup]);

  return (
    <StockShell title="Scan">
      <div className="stock-form stock-stack">
        <p className="stock-intro">{hint}</p>
        <form
          className="stock-field"
          onSubmit={(event) => {
            event.preventDefault();
            void lookup(code);
          }}
        >
          <label htmlFor="scan-code" className="stock-label">
            Barcode, NGC or vendor number
          </label>
          <div className="stock-inline">
            <input
              id="scan-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              className="stock-input stock-code-input"
              placeholder="Type the code"
              autoComplete="off"
            />
            <button type="submit" disabled={looking} className="stock-btn stock-btn-primary">
              {looking ? "Finding…" : "Find"}
            </button>
          </div>
        </form>
        {error ? <ErrorNotice>{error}</ErrorNotice> : null}
        {looking ? <Loading label="Looking up that code…" rows={1} /> : null}
        {missing && !looking && !error ? (
          <Empty
            title="No part has that barcode."
            icon={SearchX}
            action={
              <Link href="/stock/parts" className="stock-btn stock-btn-secondary stock-btn-fit">
                Search the parts list
              </Link>
            }
          >
            Search by name, or add this as a vendor number on the item.
          </Empty>
        ) : null}
        {items.length > 0 && !looking ? (
          <div className="stock-rows">
            {items.map((item) => (
              <ItemRow
                key={item.id}
                href={itemHref(item, next)}
                name={item.name}
                numbers={item} query={code}
                detail={item.location || "No shelf listed"}
                qty={item.qtyOnHand}
              />
            ))}
          </div>
        ) : null}
        {cameraOn ? (
          <video ref={videoRef} className="stock-video" playsInline muted />
        ) : (
          <video ref={videoRef} className="hidden" playsInline muted />
        )}
        <button type="button" className="stock-btn stock-btn-secondary" onClick={() => setCameraKey((value) => value + 1)}>
          <Camera size={20} aria-hidden />
          Try camera again
        </button>
      </div>
    </StockShell>
  );
}
