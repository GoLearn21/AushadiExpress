/** Turns whatever their camera made into a small square picture, on the phone. The original never leaves it. */
import { ask, el } from "../../ui.js";

const MOST = 50 * 1024;

/** `shift` is where along the longer side the square sits, 0 to 1. */
function square(img: ImageBitmap, side: number, shift: number, c = el("canvas")): HTMLCanvasElement {
  const from = Math.min(img.width, img.height); c.width = c.height = Math.min(side, from);
  c.getContext("2d")!.drawImage(img, (img.width - from) * shift, (img.height - from) * shift, from, from, 0, 0, c.width, c.height);
  return c;
}
async function small(img: ImageBitmap, shift: number): Promise<Blob> {
  for (const side of [640, 480, 320]) for (const quality of [0.86, 0.72, 0.55]) {
    const b = await new Promise<Blob | null>((ok) => square(img, side, shift).toBlob(ok, "image/jpeg", quality));
    if (b && b.size < MOST) return b;
  }
  throw new Error("I can't make that photo small enough. Try another one.");
}

/** Shows how it will look, lets them move it, and gives back the picture, or null if they changed their mind. */
export async function cropped(file: File): Promise<Blob | null> {
  const img = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => { throw new Error("I can't open that photo. Try another one."); });
  // Faces are usually in the upper half of a tall picture.
  const tall = img.height > img.width, move = el("input"); move.type = "range"; move.min = "0"; move.max = "100"; move.value = tall ? "30" : "50"; move.id = "move";
  const shift = () => Number(move.value) / 100, shown = square(img, 640, shift());
  shown.className = "portrait"; shown.setAttribute("role", "img"); shown.setAttribute("aria-label", "Your photo, as your partner will see it");
  move.oninput = () => { square(img, 640, shift(), shown); };
  const label = el("label", "", tall ? "Move up or down" : "Move left or right"); label.htmlFor = move.id;
  try {
    const yes = await ask({ title: "Is your face in the circle?", body: [shown, ...(img.width === img.height ? [] : [el("div", "field", label, move)])], yes: "Use this photo", no: "Cancel" });
    return yes ? await small(img, shift()) : null;
  } finally { img.close(); }
}
