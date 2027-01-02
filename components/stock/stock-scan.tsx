"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { StockShell } from "@/components/stock/stock-shell";

type Item = { id: string; name: string; qtyOnHand: number; location: string };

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

  const lookup = useCallback(
    async (value: string) => {
      const trimmed = value.trim();
      if (!trimmed) return;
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
          const id = body.items[0].id as string;
          router.push(next ? `/stock/items/${id}?do=${next}` : `/stock/items/${id}`);
        } else if ((body.items ?? []).length === 0) {
          setHint("No part has that barcode. Search by name, or add the barcode on the item.");
        }
      } catch {
        setError("Could not look up that barcode. Check your signal and try again.");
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
      <p className="stock-intro text-base text-[#24366e]">{hint}</p>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void lookup(code);
        }}
      >
        <label htmlFor="scan-code" className="sr-only">
          Barcode or part number
        </label>
        <input
          id="scan-code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          className="h-12 min-w-0 flex-1 rounded-md px-3"
          placeholder="Barcode or part number"
        />
        <button type="submit" className="h-12 rounded-md bg-[#8cf675] px-4 text-[#14245c]">
          Find
        </button>
      </form>
      {cameraOn ? (
        <video ref={videoRef} className="max-h-64 w-full rounded-xl bg-black object-cover" playsInline muted />
      ) : (
        <video ref={videoRef} className="hidden" playsInline muted />
      )}
      <button type="button" className="mt-2 h-12 w-full rounded-md border-2 border-[#14245c] bg-white" onClick={() => setCameraKey((value) => value + 1)}>
        Try camera again
      </button>
      {error ? <p className="stock-error rounded-md p-3 text-base">{error}</p> : null}
      <div className="grid gap-2">
        {items.map((item) => (
          <Link key={item.id} href={next ? `/stock/items/${item.id}?do=${next}` : `/stock/items/${item.id}`} className="rounded-xl border-2 border-[#9aabc8] bg-white p-4">
            <p className="font-semibold">{item.name}</p>
            <p className="text-base text-[#24366e]">{item.location}</p>
          </Link>
        ))}
      </div>
    </StockShell>
  );
}
