"use client";

import { useRef, useState, type ChangeEvent, type MouseEvent, type TouchEvent } from "react";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { Eraser, Lock, PenTool, Save, Trash2, Upload } from "lucide-react";
import {
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";

interface SignatureManagerCardProps {
  account: AuthAccountDto | null;
  onAccountUpdated: (updated: AuthAccountDto) => void;
  title?: string;
  lockMessage?: string | null;
}

export function SignatureManagerCard({
  account,
  onAccountUpdated,
  title = "Official Report Card Signature",
  lockMessage = null,
}: SignatureManagerCardProps) {
  const { setError, setNotice } = useFeedback();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [hasStroke, setHasStroke] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!account || account.scopeType !== "BRANCH") return null;

  const canSignAsClassTeacher = Boolean(account.canSignAsClassTeacher);
  const canSignAsBranchHead = Boolean(account.canSignAsBranchHead);
  const isAuthorized = canSignAsClassTeacher || canSignAsBranchHead;

  const roleBadge = canSignAsBranchHead
    ? "Designated Branch / Principal Signatory"
    : canSignAsClassTeacher
      ? "Active Class Teacher Signatory"
      : "Not Designated";

  const getCoords = (
    e: MouseEvent<HTMLCanvasElement> | TouchEvent<HTMLCanvasElement>,
  ): { x: number; y: number } => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    if ("touches" in e && e.touches[0]) {
      return {
        x: (e.touches[0].clientX - rect.left) * scaleX,
        y: (e.touches[0].clientY - rect.top) * scaleY,
      };
    }
    const mouse = e as MouseEvent<HTMLCanvasElement>;
    return {
      x: (mouse.clientX - rect.left) * scaleX,
      y: (mouse.clientY - rect.top) * scaleY,
    };
  };

  const startDraw = (e: MouseEvent<HTMLCanvasElement> | TouchEvent<HTMLCanvasElement>) => {
    if (!isAuthorized) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const { x, y } = getCoords(e);
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x, y);
    setDrawing(true);
    setHasStroke(true);
  };

  const moveDraw = (e: MouseEvent<HTMLCanvasElement> | TouchEvent<HTMLCanvasElement>) => {
    if (!drawing || !isAuthorized) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const { x, y } = getCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const endDraw = () => {
    setDrawing(false);
  };

  const handleClearCanvas = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  };

  const handleSaveCanvas = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasStroke) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const dataUrl = canvas.toDataURL("image/png");
      const res = await apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/profile/signature", {
        method: "POST",
        body: JSON.stringify({
          mimeType: "image/png",
          base64Data: dataUrl,
        }),
      });
      onAccountUpdated(res.account);
      handleClearCanvas();
      setNotice("Signature saved. It will appear automatically on student report cards.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save signature");
    } finally {
      setSaving(false);
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.type !== "image/png" && file.type !== "image/jpeg") {
      setError("Upload a PNG or JPEG image file for your signature.");
      return;
    }
    if (file.size > 1_500_000) {
      setError("Signature image must be smaller than 1.5 MB.");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
        reader.onerror = () => reject(new Error("Could not read file"));
        reader.readAsDataURL(file);
      });
      const res = await apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/profile/signature", {
        method: "POST",
        body: JSON.stringify({
          mimeType: file.type,
          base64Data,
        }),
      });
      onAccountUpdated(res.account);
      setNotice("Signature image uploaded and activated on report cards.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to upload signature");
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveSignature = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/profile/signature", {
        method: "DELETE",
      });
      onAccountUpdated(res.account);
      setNotice("Signature removed.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to remove signature");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SectionCard
      title={
        <div className="flex items-center gap-2">
          <PenTool className="w-4 h-4 text-[var(--text-muted)]" />
          <h2 className="text-sm font-semibold">{title}</h2>
        </div>
      }
      description="Draw or upload a transparent PNG/JPEG signature to embed automatically on PDF report cards."
      actions={
        <StatusBadge tone={isAuthorized ? "success" : "neutral"} dot>
          {roleBadge}
        </StatusBadge>
      }
    >
      {!isAuthorized ? (
        <div className="flex items-start gap-2.5 p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs text-[var(--text-muted)]">
          <Lock className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            {lockMessage ||
              "Signatures are restricted to active Class Teachers and the single designated Branch Report Signatory to prevent conflicts."}
          </span>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start text-xs">
          <div className="lg:col-span-5 space-y-3">
            <span className="font-semibold block text-[var(--text-muted)] uppercase tracking-wider text-[11px]">
              Current Saved Signature
            </span>
            <div className="h-32 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-white flex items-center justify-center p-3 overflow-hidden">
              {account.signatureUrl ? (
                <img
                  src={account.signatureUrl}
                  alt={`${account.fullName} signature`}
                  className="max-h-24 max-w-full object-contain"
                />
              ) : (
                <span className="text-slate-400">No signature saved yet</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SecondaryButton
                type="button"
                disabled={saving}
                onClick={() => fileInputRef.current?.click()}
                className="py-1.5 px-3 text-xs"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload PNG / JPG</span>
              </SecondaryButton>
              {account.signatureUrl && (
                <SecondaryButton
                  type="button"
                  disabled={saving}
                  onClick={() => void handleRemoveSignature()}
                  className="py-1.5 px-3 text-xs text-[var(--status-error)]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </SecondaryButton>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg"
                onChange={handleFileUpload}
                className="hidden"
              />
            </div>
          </div>

          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--text-muted)] uppercase tracking-wider text-[11px]">
                Draw Signature Here
              </span>
              <button
                type="button"
                onClick={handleClearCanvas}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <Eraser className="w-3 h-3" />
                <span>Clear Pad</span>
              </button>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-white overflow-hidden">
              <canvas
                ref={canvasRef}
                width={480}
                height={140}
                onMouseDown={startDraw}
                onMouseMove={moveDraw}
                onMouseUp={endDraw}
                onMouseLeave={endDraw}
                onTouchStart={startDraw}
                onTouchMove={moveDraw}
                onTouchEnd={endDraw}
                className="w-full h-32 cursor-crosshair touch-none block"
              />
            </div>
            <div className="flex justify-end">
              <PrimaryButton
                type="button"
                disabled={saving || !hasStroke}
                onClick={() => void handleSaveCanvas()}
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? "Saving..." : "Save Drawn Signature"}</span>
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </SectionCard>
  );
}
