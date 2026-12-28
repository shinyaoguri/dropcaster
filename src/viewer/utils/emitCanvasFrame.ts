/**
 * 描き終えた canvas を captureStream() したときに、いまの絵をフレームとして 1 枚出させる (#298)。
 *
 * captureStream() は捕まえた後の描画だけをフレームにする。noLoop() の作品のように、捕まえる前に
 * 描き終えて次に描かない canvas からは 1 枚も出ず、出力は黒いままになる (fps の指定や
 * requestFrame() でも出ない)。作品に描き直させると random() などで絵が変わるので、
 * 画素も描画の状態も変えない描画を 1 回だけ行う。
 *
 * 絵が残っていない canvas には触らない。まだ context の無い canvas に getContext() を呼ぶと、
 * 作品が後で別の種類の context を取れなくなる。preserveDrawingBuffer: false の WebGL は
 * 合成後にバッファが消えていて、フレームを出しても黒になる。どちらも透明に見えるので、
 * 透明でない画素があるときだけ描く。
 */
export function emitCanvasFrame(canvas: HTMLCanvasElement): void {
  if (!hasPicture(canvas)) return;
  // 絵があるなら context は既にある。種類の違う getContext() は null を返すだけで何も変えない
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.save();
    ctx.globalAlpha = 0;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    return;
  }
  const gl2 = canvas.getContext('webgl2');
  const gl = gl2 ?? canvas.getContext('webgl');
  if (!gl || gl.isContextLost()) return;
  // 作品が別の framebuffer を束ねたままでも canvas 自身に描き、終わったら元に戻す
  const target = gl2 ? gl2.DRAW_FRAMEBUFFER : gl.FRAMEBUFFER;
  const framebuffer = gl.getParameter(gl2 ? gl2.DRAW_FRAMEBUFFER_BINDING : gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
  const scissorTest = gl.isEnabled(gl.SCISSOR_TEST);
  const [x, y, width, height] = gl.getParameter(gl.SCISSOR_BOX) as Int32Array;
  gl.bindFramebuffer(target, null);
  gl.enable(gl.SCISSOR_TEST);
  gl.scissor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.scissor(x, y, width, height);
  if (!scissorTest) gl.disable(gl.SCISSOR_TEST);
  gl.bindFramebuffer(target, framebuffer);
}

/** 絵の有無を見るときの長辺の上限。大きな canvas でも読み戻しを軽くする。 */
const PROBE_SIZE = 512;

/** canvas に透明でない画素があるか。canvas には触らず、縮めた写しを読む。 */
function hasPicture(canvas: HTMLCanvasElement): boolean {
  if (canvas.width === 0 || canvas.height === 0) return false;
  const scale = Math.min(1, PROBE_SIZE / Math.max(canvas.width, canvas.height));
  const probe = document.createElement('canvas');
  probe.width = Math.max(1, Math.round(canvas.width * scale));
  probe.height = Math.max(1, Math.round(canvas.height * scale));
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(canvas, 0, 0, probe.width, probe.height);
  const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) return true;
  return false;
}
