import type { Server } from 'socket.io';
import { ProductivityStore } from './productivity.store';

export class ProductivityService {
  private interval: NodeJS.Timeout | undefined;

  constructor(
    private readonly store: ProductivityStore,
    private readonly io: Server
  ) {}

  notifyChange(resource: string): void {
    this.io.emit('productivity:changed', { resource });
  }

  start(): void {
    if (this.interval) return;
    this.interval = setInterval(() => this.tick(), 1000);
    this.tick();
  }

  stop(): void {
    if (!this.interval) return;
    clearInterval(this.interval);
    this.interval = undefined;
  }

  private tick(): void {
    try {
      const completedTimers = this.store.completeExpiredTimers();
      if (completedTimers.length) {
        this.notifyChange('timers');
        this.notifyChange('focus');
      }
      const dueReminders = this.store.fireDueReminders();
      if (dueReminders.length) {
        this.notifyChange('reminders');
        for (const reminder of dueReminders) {
          this.io.emit('productivity:reminder-fired', reminder);
        }
      }
    } catch (error) {
      console.error('Failed to process scheduled productivity items:', error);
    }
  }
}
