import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const FFT_SIZE = 512;
const BAND_COUNT = 24;
const SAMPLE_RATE = 16000;
const FRAME_INTERVAL_MS = 20;

export interface AudioSpectrumFrame {
  available: boolean;
  bands: number[];
  capturedAt: string;
  error?: string;
}

const transform = (real: Float32Array, imaginary: Float32Array): void => {
  const size = real.length;
  let j = 0;
  for (let i = 1; i < size; i += 1) {
    let bit = size >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const realValue = real[i];
      real[i] = real[j];
      real[j] = realValue;
      const imaginaryValue = imaginary[i];
      imaginary[i] = imaginary[j];
      imaginary[j] = imaginaryValue;
    }
  }

  for (let length = 2; length <= size; length <<= 1) {
    const angle = (-2 * Math.PI) / length;
    const stepReal = Math.cos(angle);
    const stepImaginary = Math.sin(angle);
    for (let start = 0; start < size; start += length) {
      let factorReal = 1;
      let factorImaginary = 0;
      const half = length >> 1;
      for (let offset = 0; offset < half; offset += 1) {
        const even = start + offset;
        const odd = even + half;
        const oddReal =
          real[odd] * factorReal - imaginary[odd] * factorImaginary;
        const oddImaginary =
          real[odd] * factorImaginary + imaginary[odd] * factorReal;
        real[odd] = real[even] - oddReal;
        imaginary[odd] = imaginary[even] - oddImaginary;
        real[even] += oddReal;
        imaginary[even] += oddImaginary;
        const nextReal = factorReal * stepReal - factorImaginary * stepImaginary;
        factorImaginary =
          factorReal * stepImaginary + factorImaginary * stepReal;
        factorReal = nextReal;
      }
    }
  }
};

const createBands = (buffer: Buffer): number[] => {
  const real = new Float32Array(FFT_SIZE);
  const imaginary = new Float32Array(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i += 1) {
    const sample = buffer.readFloatLE(i * 4);
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1));
    real[i] = sample * window;
  }
  transform(real, imaginary);

  return Array.from({ length: BAND_COUNT }, (_value, band) => {
    const lowBin = Math.max(1, Math.floor((FFT_SIZE / 2) * Math.pow(band / BAND_COUNT, 2)));
    const highBin = Math.max(
      lowBin + 1,
      Math.floor((FFT_SIZE / 2) * Math.pow((band + 1) / BAND_COUNT, 2))
    );
    let power = 0;
    let count = 0;
    for (let bin = lowBin; bin < Math.min(highBin, FFT_SIZE / 2); bin += 1) {
      power += real[bin] * real[bin] + imaginary[bin] * imaginary[bin];
      count += 1;
    }
    const amplitude = count ? Math.sqrt(power / count) * (2 / FFT_SIZE) : 0;
    const decibels = amplitude > 0 ? 20 * Math.log10(amplitude) : -100;
    return Math.max(0, Math.min(100, Math.round(((decibels + 65) / 47) * 100)));
  });
};

export class SystemAudioSpectrumService extends EventEmitter {
  private capture: ChildProcessWithoutNullStreams | undefined;
  private starting: Promise<void> | undefined;
  private pending: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  private lastFrameAt = 0;
  private generation = 0;
  private captureErrorOutput = '';

  async start(): Promise<void> {
    if (this.capture) return;
    if (this.starting) return this.starting;
    const generation = ++this.generation;
    const starting = this.startCapture(generation);
    this.starting = starting;
    try {
      await starting;
    } finally {
      if (this.starting === starting) this.starting = undefined;
    }
  }

  private async startCapture(generation: number): Promise<void> {
    try {
      const { stdout } = await execFileAsync('pactl', ['get-default-sink'], { timeout: 3000 });
      if (this.generation !== generation) return;
      const sink = stdout.trim();
      if (!sink || /[\r\n]/.test(sink)) {
        throw new Error('The default audio output could not be identified.');
      }

      const capture = spawn(
        'parec',
        [
          `--device=${sink}.monitor`,
          '--format=float32le',
          `--rate=${SAMPLE_RATE}`,
          '--channels=1',
          '--latency-msec=10',
          '--process-time-msec=5'
        ],
        { stdio: 'pipe' }
      );
      this.capture = capture;
      this.pending = Buffer.alloc(0);
      this.lastFrameAt = 0;
      this.captureErrorOutput = '';
      capture.stdout.on('data', (chunk: Buffer) => this.handleAudioData(chunk));
      capture.stderr.on('data', (chunk: Buffer) => {
        this.captureErrorOutput = (this.captureErrorOutput + chunk.toString()).slice(-1000);
      });
      capture.once('spawn', () => {
        this.emitFrame({
          available: true,
          bands: Array(BAND_COUNT).fill(0),
          capturedAt: new Date().toISOString()
        });
      });
      capture.on('error', (error) => this.handleUnavailable(generation, error.message));
      capture.on('close', (code) => {
        if (this.generation === generation && this.capture === capture) {
          if (code !== 0 && this.captureErrorOutput.trim()) {
            console.error('System audio capture failed:', this.captureErrorOutput.trim());
          }
          this.handleUnavailable(
            generation,
            code === 0
              ? 'Audio capture stopped.'
              : 'System audio loopback is unavailable. Check that the default output exposes a monitor source.'
          );
        }
      });
    } catch (error) {
      this.handleUnavailable(
        generation,
        error instanceof Error ? error.message : 'System audio loopback is unavailable.'
      );
    }
  }

  async restart(): Promise<void> {
    await this.stop();
    await this.start();
  }

  async stop(): Promise<void> {
    this.generation += 1;
    this.starting = undefined;
    const capture = this.capture;
    this.capture = undefined;
    this.pending = Buffer.alloc(0);
    if (capture && capture.exitCode === null) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          if (capture.exitCode === null) capture.kill('SIGKILL');
          resolve();
        }, 1000);
        capture.once('close', () => {
          clearTimeout(timer);
          resolve();
        });
        capture.kill('SIGTERM');
      });
    }
    this.emitFrame({
      available: false,
      bands: Array(BAND_COUNT).fill(0),
      capturedAt: new Date().toISOString()
    });
  }

  private handleAudioData(chunk: Buffer): void {
    this.pending = this.pending.length ? Buffer.concat([this.pending, chunk]) : chunk;
    const frameBytes = FFT_SIZE * 4;
    const completeBytes = Math.floor(this.pending.length / frameBytes) * frameBytes;
    if (!completeBytes) return;
    const latestFrame = this.pending.subarray(completeBytes - frameBytes, completeBytes);
    this.pending = this.pending.subarray(completeBytes);
    const now = Date.now();
    if (now - this.lastFrameAt >= FRAME_INTERVAL_MS) {
      this.lastFrameAt = now;
      this.emitFrame({
        available: true,
        bands: createBands(latestFrame),
        capturedAt: new Date(now).toISOString()
      });
    }
  }

  private handleUnavailable(generation: number, error: string): void {
    if (this.generation !== generation) return;
    this.capture = undefined;
    this.pending = Buffer.alloc(0);
    this.emitFrame({
      available: false,
      bands: Array(BAND_COUNT).fill(0),
      capturedAt: new Date().toISOString(),
      error
    });
  }

  private emitFrame(frame: AudioSpectrumFrame): void {
    this.emit('spectrum', frame);
  }
}
