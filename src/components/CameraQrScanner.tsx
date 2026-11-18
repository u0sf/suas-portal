import { useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";

interface CameraQrScannerProps {
  onScan: (decodedText: string) => void;
  isPaused?: boolean;
}

export function CameraQrScanner({ onScan, isPaused = false }: CameraQrScannerProps) {
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);
  const [isStarting, setIsStarting] = useState(true);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    const elementId = "suas-qr-reader-container";

    const scanner = new Html5Qrcode(elementId, { verbose: false });
    scannerRef.current = scanner;

    const startCamera = async () => {
      try {
        setIsStarting(true);
        setCameraError(null);

        await scanner.start(
          { facingMode: "environment" },
          {
            fps: 10,
            qrbox: { width: 220, height: 220 },
            aspectRatio: 1.0,
          },
          (decodedText) => {
            if (isMountedRef.current && !isPaused) {
              onScan(decodedText);
            }
          },
          () => {
            // frame scanning tick
          }
        );

        if (isMountedRef.current) {
          setIsStarting(false);
          // Check torch capability
          try {
            const capabilities = scanner.getRunningTrackCapabilities();
            if (capabilities && (capabilities as any).torch) {
              setHasTorch(true);
            }
          } catch {
            // Torch check unsupported
          }
        }
      } catch (err: any) {
        if (isMountedRef.current) {
          setIsStarting(false);
          setCameraError(
            err?.message ||
              "Unable to access camera. Please allow camera permissions in your browser or enter the session token below."
          );
        }
      }
    };

    startCamera();

    return () => {
      isMountedRef.current = false;
      if (scannerRef.current) {
        if (scannerRef.current.isScanning) {
          scannerRef.current
            .stop()
            .catch(() => {})
            .finally(() => {
              try {
                scannerRef.current?.clear();
              } catch {}
            });
        } else {
          try {
            scannerRef.current.clear();
          } catch {}
        }
      }
    };
  }, []);

  const toggleTorch = async () => {
    if (!scannerRef.current || !hasTorch) return;
    try {
      const nextState = !torchOn;
      await scannerRef.current.applyVideoConstraints({
        advanced: [{ torch: nextState } as any],
      });
      setTorchOn(nextState);
    } catch (e) {
      console.warn("Torch toggle not supported on this device", e);
    }
  };

  return (
    <div className="relative mt-5 h-[310px] w-full overflow-hidden rounded-2xl bg-[#111827] shadow-inner">
      <div id="suas-qr-reader-container" className="h-full w-full [&_video]:h-full [&_video]:w-full [&_video]:object-cover" />

      {/* Camera scan viewfinder overlay */}
      {!cameraError && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="absolute left-4 top-3 text-[9px] font-semibold tracking-wider text-[#cbd5e1]/80">
            LIVE CAMERA SCANNER
          </span>

          <div className="relative size-[210px] rounded-xl border-2 border-dashed border-[#f87171]/80">
            {/* Corner brackets */}
            <div className="absolute -left-1 -top-1 size-5 border-l-4 border-t-4 border-[#8e1b24]" />
            <div className="absolute -right-1 -top-1 size-5 border-r-4 border-t-4 border-[#8e1b24]" />
            <div className="absolute -bottom-1 -left-1 size-5 border-b-4 border-l-4 border-[#8e1b24]" />
            <div className="absolute -bottom-1 -right-1 size-5 border-b-4 border-r-4 border-[#8e1b24]" />

            {/* Scanning animated red laser bar */}
            <div className="absolute left-1 right-1 top-1/2 h-0.5 animate-pulse bg-gradient-to-r from-transparent via-[#ef4444] to-transparent shadow-[0_0_8px_#ef4444]" />
          </div>

          <p className="mt-4 text-[11px] font-medium text-white/80 drop-shadow">
            Align NMU QR code within frame
          </p>
        </div>
      )}

      {/* Starting indicator */}
      {isStarting && !cameraError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#111827]/80 text-white">
          <div className="size-8 animate-spin rounded-full border-2 border-white/20 border-t-[#8e1b24]" />
          <p className="mt-3 text-xs text-[#cbd5e1]">Opening camera...</p>
        </div>
      )}

      {/* Torch Toggle Button */}
      {hasTorch && (
        <button
          type="button"
          onClick={toggleTorch}
          className={`absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full px-4 py-1.5 text-xs font-semibold shadow-md backdrop-blur transition ${
            torchOn ? "bg-amber-400 text-black" : "bg-[#334155]/90 text-white hover:bg-[#475569]"
          }`}
        >
          {torchOn ? "Flash On" : "Flash Off"}
        </button>
      )}

      {/* Error state */}
      {cameraError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#182230] p-6 text-center text-white">
          <div className="flex size-12 items-center justify-center rounded-full bg-red-950/60 text-red-400">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <line x1="15" y1="9" x2="9" y2="15" />
              <line x1="9" y1="9" x2="15" y2="15" />
            </svg>
          </div>
          <p className="mt-3 text-xs font-semibold text-red-200">Camera Notice</p>
          <p className="mt-1 text-[11px] leading-relaxed text-[#94a3b8]">{cameraError}</p>
          <p className="mt-3 text-[10px] text-amber-300">
            You can type or paste the code into the manual token box below.
          </p>
        </div>
      )}
    </div>
  );
}
