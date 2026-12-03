import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AudioOutputOption } from './media.schema';

const execFileAsync = promisify(execFile);

export class AudioRoutingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AudioRoutingError';
  }
}

const runPactl = async (args: string[]): Promise<string> => {
  try {
    const { stdout } = await execFileAsync('pactl', args, {
      timeout: 3000,
      maxBuffer: 1024 * 1024
    });
    return stdout;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new AudioRoutingError(`PulseAudio/PipeWire audio control failed: ${detail}`);
  }
};

export class AudioRoutingService {
  async getOutputs(): Promise<AudioOutputOption[]> {
    const [sinkOutput, defaultOutput] = await Promise.all([
      runPactl(['list', 'sinks']),
      runPactl(['get-default-sink'])
    ]);
    const defaultId = defaultOutput.trim();
    return sinkOutput
      .split(/\n(?=Sink #)/)
      .map((sink) => {
        const id = sink.match(/^\s*Name:\s*(.+)$/m)?.[1]?.trim();
        const name = sink.match(/^\s*Description:\s*(.+)$/m)?.[1]?.trim();
        return id && name ? { id, name, isDefault: id === defaultId } : null;
      })
      .filter((output): output is AudioOutputOption => output !== null);
  }

  async selectOutput(outputId: string): Promise<void> {
    const outputs = await this.getOutputs();
    if (!outputs.some((output) => output.id === outputId)) {
      throw new AudioRoutingError('That audio output is no longer available.');
    }

    await runPactl(['set-default-sink', outputId]);
    const inputRows = await runPactl(['list', 'short', 'sink-inputs']);
    const inputIds = inputRows
      .split('\n')
      .map((row) => row.trim().split(/\s+/)[0])
      .filter((id) => /^\d+$/.test(id));
    const moveResults = await Promise.allSettled(
      inputIds.map((id) => runPactl(['move-sink-input', id, outputId]))
    );
    if (moveResults.some((result) => result.status === 'rejected')) {
      throw new AudioRoutingError(
        'The default output changed, but one or more active audio streams could not be moved.'
      );
    }
  }
}
