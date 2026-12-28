/**
 * 描き終えた canvas を captureStream() したときに、いまの絵をフレームとして 1 枚出させる (#298)。
 *
 * captureStream() は捕まえた後の描画だけをフレームにする。noLoop() の作品のように、捕まえる前に
 * 描き終えて次に描かない canvas からは 1 枚も出ず、出力は黒いままになる (fps の指定や
 * requestFrame() でも出ない)。作品に描き直させると random() などで絵が変わるので、
 * 画素も描画の状態も変えない描画を 1 回だけ行う。
 *
 * 次の canvas には触らない:
 * - 絵が残っていない canvas。まだ context が無いと、ここで getContext() を呼ぶことで、作品が後で
 *   別の種類の context を取れなくなる。
 * - preserveDrawingBuffer: false の WebGL。合成後にバッファが消えているので、描くと画面の絵まで消える。
 *
 * 補助の処理なので、できなくても (transferControlToOffscreen() 済みなど) 取り込みは続ける。
 */
export function emitCanvasFrame(canvas: HTMLCanvasElement): void {
  try {
    if (!hasPicture(canvas)) return;
    // 絵があるなら context は既にある。種類の違う getContext() は null を返すだけで何も変えない
    const ctx = canvas.getContext('2d');
    if (ctx) return drawNothing2d(ctx);
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (gl?.getContextAttributes()?.preserveDrawingBuffer) drawNothingWebgl(gl);
  } catch (error) {
    console.warn('emitCanvasFrame: いまの絵をフレームとして出せませんでした:', error);
  }
}

/** 作品が残した合成方法 (copy・destination-in など) や変換のままだと、絵が消えるか何も描かれない。 */
function drawNothing2d(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.resetTransform();
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.globalAlpha = 0;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

/** 大きさ 0 の範囲を clear する。作品が別の framebuffer を束ねたままでも canvas 自身に描く。 */
function drawNothingWebgl(gl: WebGLRenderingContext | WebGL2RenderingContext): void {
  const gl2 = 'DRAW_FRAMEBUFFER' in gl ? gl : null;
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
  ctx.imageSmoothingQuality = 'high'; // 透明な地に細い線だけの絵を、縮めて見落とさない
  ctx.drawImage(canvas, 0, 0, probe.width, probe.height);
  const { data } = ctx.getImageData(0, 0, probe.width, probe.height);
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) return true;
  return false;
}
