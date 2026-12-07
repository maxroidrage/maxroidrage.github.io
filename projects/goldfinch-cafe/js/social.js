import { categoryLabel, formatDate, formatPrice, tagLabel } from "./shared.js";

/**
 * Write a social caption for a published special.
 * Template-based for now. Swap the body of this function for an
 * LLM-written caption in a later pass — the manager board already
 * calls writeCaption(special) and does not depend on how it is produced.
 */
export function writeCaption(special) {
  const name = special.dish_name || "Today's special";
  const price = formatPrice(special.price);
  const tags = (special.dietary_tags || [])
    .map((t) => (t === "spicy" ? "#Spicy" : `#${t}`))
    .join(" ");
  const desc = String(special.description || "").trim();
  const when = formatDate(special.available_on);
  const bits = [
    `Today at The Goldfinch: ${name}${price ? ` — ${price}` : ""}.`,
  ];
  if (desc) bits.push(desc);
  if (when) bits.push(`On the board for ${when}.`);
  bits.push(`#TheGoldfinch #RaleighEats #DailySpecials ${tags}`.trim());
  return bits.join(" ");
}

export async function drawSpecialGraphic(canvas, special) {
  const size = 1080;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
  } catch (err) {
    /* Use fallbacks if the webfonts are still loading. */
  }

  const ink = "#1C1712";
  const paper = "#FBF4E6";
  const gold = "#E2A01A";
  const paprika = "#C43C28";
  const sage = "#3F6B54";

  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, size, 28);
  ctx.fillRect(0, size - 28, size, 28);
  ctx.fillRect(0, 0, 28, size);
  ctx.fillRect(size - 28, 0, 28, size);

  ctx.strokeStyle = gold;
  ctx.lineWidth = 6;
  ctx.strokeRect(56, 56, size - 112, size - 112);

  ctx.fillStyle = gold;
  ctx.beginPath();
  ctx.arc(160, 200, 48, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = ink;
  ctx.font = "700 28px 'Source Sans 3', sans-serif";
  ctx.fillText("THE", 230, 186);
  ctx.font = "600 54px Besley, Georgia, serif";
  ctx.fillText("Goldfinch", 230, 238);

  ctx.fillStyle = paprika;
  ctx.font = "700 22px 'Source Sans 3', sans-serif";
  ctx.letterSpacing = "0.18em";
  ctx.fillText("TODAY'S SPECIAL", 160, 340);
  ctx.letterSpacing = "0";

  const name = special.dish_name || "Today's special";
  ctx.fillStyle = ink;
  wrapText(ctx, name, 160, 430, 760, 86, "600 80px Besley, Georgia, serif");

  const desc = String(special.description || "").trim();
  if (desc) {
    ctx.fillStyle = "#5C5348";
    wrapText(ctx, desc, 160, 650, 760, 42, "400 32px 'Source Sans 3', sans-serif");
  }

  ctx.fillStyle = ink;
  ctx.font = "700 72px Besley, Georgia, serif";
  ctx.fillText(formatPrice(special.price) || "", 160, 860);

  const meta = [categoryLabel(special.category), formatDate(special.available_on)]
    .filter(Boolean)
    .join("  ·  ");
  ctx.fillStyle = sage;
  ctx.font = "600 26px 'Source Sans 3', sans-serif";
  ctx.fillText(meta, 160, 910);

  const tags = special.dietary_tags || [];
  let x = 160;
  const y = 970;
  tags.forEach((tag) => {
    const label = tagLabel(tag);
    ctx.font = "700 22px 'Source Sans 3', sans-serif";
    const w = ctx.measureText(label).width + 36;
    ctx.fillStyle = "#F3E6CC";
    roundRect(ctx, x, y - 28, w, 40, 20);
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.fillText(label, x + 18, y);
    x += w + 14;
  });
}

export function downloadCanvas(canvas, filename) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Could not build the image."));
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      resolve();
    }, "image/png");
  });
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, font) {
  ctx.font = font;
  const words = String(text).split(/\s+/);
  let line = "";
  let yy = y;
  let lines = 0;
  for (let i = 0; i < words.length; i += 1) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, yy);
      line = words[i];
      yy += lineHeight;
      lines += 1;
      if (lines >= 3) {
        ctx.fillText(trimTo(ctx, line + "…", maxWidth), x, yy);
        return yy;
      }
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, yy);
  return yy;
}

function trimTo(ctx, text, maxWidth) {
  let s = text;
  while (s.length > 1 && ctx.measureText(s).width > maxWidth) s = s.slice(0, -2) + "…";
  return s;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
