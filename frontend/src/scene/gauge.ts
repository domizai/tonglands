/** How long the graphics card works on a picture. That pictures come slowly alone doesn't say why: a page in the background is
 *  shown less often, and somebody else may be using the card. Not every browser tells; then nothing is known. */

const EVERY = 5; // pictures: measuring costs a little itself
const KEPT = 7;

export class Gauge {
  private readonly ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private asked?: WebGLQuery;
  private open = false;
  private count = 0;
  private times: number[] = [];

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  }

  /** Around everything that is drawn for a picture. */
  begin(): void {
    const { gl, ext } = this;
    if (!ext) return;
    if (this.asked && gl.getQueryParameter(this.asked, gl.QUERY_RESULT_AVAILABLE)) {
      // Not if the card was doing something else in between, such as waking up.
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) this.times.push(gl.getQueryParameter(this.asked, gl.QUERY_RESULT) / 1e6);
      if (this.times.length > KEPT) this.times.shift();
      gl.deleteQuery(this.asked);
      this.asked = undefined;
    }
    if (this.asked || this.count++ % EVERY) return;
    const query = gl.createQuery();
    if (!query) return;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    [this.asked, this.open] = [query, true];
  }
  end(): void {
    if (this.open) this.gl.endQuery(this.ext!.TIME_ELAPSED_EXT);
    this.open = false;
  }

  /** After a change what was measured before says nothing. */
  clear(): void {
    this.times = [];
  }

  /** Milliseconds, or undefined if it isn't known. */
  get ms(): number | undefined {
    return this.times.length < 3 ? undefined : this.times.slice().sort((a, b) => a - b)[this.times.length >> 1];
  }
}
