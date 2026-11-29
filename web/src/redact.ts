// "Cover details": the reviewer drags boxes over their phone number, account number or name.
// The boxes are burned into a new JPEG on this device, so the original never leaves the browser.

export function coverDetails(src: Blob): Promise<Blob | null> {
  return new Promise(async (resolve) => {
    const bmp = await createImageBitmap(src);
    const canvas = document.createElement("canvas");
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext("2d")!;
    const boxes: [number, number, number, number][] = [];
    let drag: { x: number; y: number; w: number; h: number } | null = null;

    const draw = () => {
      ctx.drawImage(bmp, 0, 0);
      ctx.fillStyle = "#0e1120";
      for (const [x, y, w, h] of boxes) ctx.fillRect(x, y, w, h);
      if (drag) {
        ctx.fillStyle = "rgba(14,17,32,.6)";
        ctx.fillRect(drag.x, drag.y, drag.w, drag.h);
      }
    };
    const pt = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * canvas.width, y: ((e.clientY - r.top) / r.height) * canvas.height };
    };
    canvas.onpointerdown = (e) => {
      canvas.setPointerCapture(e.pointerId);
      const p = pt(e);
      drag = { x: p.x, y: p.y, w: 0, h: 0 };
    };
    canvas.onpointermove = (e) => {
      if (!drag) return;
      const p = pt(e);
      drag.w = p.x - drag.x;
      drag.h = p.y - drag.y;
      draw();
    };
    canvas.onpointerup = () => {
      if (drag && Math.abs(drag.w) > 4 && Math.abs(drag.h) > 4) {
        const x = Math.min(drag.x, drag.x + drag.w), y = Math.min(drag.y, drag.y + drag.h);
        boxes.push([x, y, Math.abs(drag.w), Math.abs(drag.h)]);
      }
      drag = null;
      draw();
    };
    draw();

    const dlg = document.createElement("dialog");
    dlg.className = "cover";
    const head = document.createElement("div");
    head.className = "cover-head";
    head.innerHTML = "<strong>Cover your details</strong><span>Drag over phone numbers, account numbers or names you don't want shown.</span>";
    const stage = document.createElement("div");
    stage.className = "cover-stage";
    stage.append(canvas);
    const bar = document.createElement("div");
    bar.className = "cover-bar";
    const btn = (label: string, cls: string, fn: () => void) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = cls;
      b.textContent = label;
      b.onclick = fn;
      return b;
    };
    const close = (v: Blob | null) => { dlg.close(); dlg.remove(); resolve(v); };
    bar.append(
      btn("Undo", "ghost", () => { boxes.pop(); draw(); }),
      btn("Cancel", "ghost", () => close(null)),
      btn("Done", "primary", () => canvas.toBlob((b) => close(b), "image/jpeg", 0.9)),
    );
    dlg.append(head, stage, bar);
    dlg.oncancel = (e) => { e.preventDefault(); close(null); };
    document.body.append(dlg);
    dlg.showModal();
  });
}
