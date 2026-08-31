import { randomUUID } from "node:crypto";
import type {
  EventId,
  ServerEvent,
  ServerInstanceId,
} from "@kiss-worker/protocol";

export type EventSubscriber = (eventJson: string) => void;

export type BroadcastEvent = ServerEvent extends infer Event
  ? Event extends { type: string; payload: unknown }
    ? Pick<Event, "type" | "payload">
    : never
  : never;

export class EventBroadcaster {
  readonly #serverInstanceId: ServerInstanceId;
  readonly #subscribers = new Set<EventSubscriber>();
  readonly #eventBuffer: ServerEvent[] = [];
  readonly #maxBufferSize: number;
  #sequence = 0;
  #stateRevision = 0;

  constructor(serverInstanceId: ServerInstanceId, maxBufferSize = 500) {
    this.#serverInstanceId = serverInstanceId;
    this.#maxBufferSize = maxBufferSize;
  }

  get serverInstanceId(): ServerInstanceId {
    return this.#serverInstanceId;
  }

  get sequence(): number {
    return this.#sequence;
  }

  get stateRevision(): number {
    return this.#stateRevision;
  }

  incrementRevision(): number {
    return ++this.#stateRevision;
  }

  subscribe(subscriber: EventSubscriber): () => void {
    this.#subscribers.add(subscriber);
    return () => this.#subscribers.delete(subscriber);
  }

  broadcast(event: BroadcastEvent): ServerEvent {
    this.#sequence += 1;
    const serverEvent = {
      serverInstanceId: this.#serverInstanceId,
      sequence: this.#sequence,
      stateRevision: this.#stateRevision,
      eventId: randomUUID() as EventId,
      type: event.type,
      payload: event.payload,
    } as ServerEvent;

    this.#eventBuffer.push(serverEvent);
    if (this.#eventBuffer.length > this.#maxBufferSize) {
      this.#eventBuffer.shift();
    }

    const json = JSON.stringify(serverEvent);
    for (const subscriber of this.#subscribers) {
      try {
        subscriber(json);
      } catch {
        // ignore subscriber write errors
      }
    }
    return serverEvent;
  }

  getRecentEventsSince(sequence: number): ServerEvent[] {
    return this.#eventBuffer.filter((event) => event.sequence > sequence);
  }

  canReplaySince(sequence: number): boolean {
    const firstEvent = this.#eventBuffer[0];
    return !firstEvent || sequence >= firstEvent.sequence - 1;
  }
}
