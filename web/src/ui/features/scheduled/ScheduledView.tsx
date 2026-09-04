import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import type {
  AgentClient,
  ScheduledExecution,
  ScheduledTask,
  ScheduledTaskSchedule,
  ScheduledTasksResponse,
} from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";
import {
  Badge,
  Button,
  EmptyState,
  PageHeader,
} from "../../components/primitives";

type ScheduledBridge = Pick<
  AgentClient,
  | "getScheduledTasks"
  | "createScheduledTask"
  | "updateScheduledTask"
  | "setScheduledTaskStatus"
  | "deleteScheduledTask"
  | "runScheduledTask"
  | "triggerScheduledTasks"
  | "subscribeScheduledTasks"
  | "subscribeScheduledExecutions"
  | "suggestNewSessionFolder"
>;

type ScheduleKind = ScheduledTaskSchedule["kind"];
type ScheduledExecutionMap = Record<string, ScheduledExecution[]>;

function defaultTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function localDateTimeValue(value: string | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date);
  } catch {
    return value;
  }
}

export type ScheduledViewProps = {
  agentBridge?: ScheduledBridge;
};

export function ScheduledView(props: ScheduledViewProps) {
  const { t } = useI18n();
  const [tasks, setTasks] = createSignal<ScheduledTask[]>([]);
  const [executions, setExecutions] = createSignal<ScheduledExecutionMap>({});
  const [loading, setLoading] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string>();
  const [editingTaskId, setEditingTaskId] = createSignal<string>();
  const [title, setTitle] = createSignal("");
  const [instruction, setInstruction] = createSignal("");
  const [cwd, setCwd] = createSignal("");
  const [kind, setKind] = createSignal<ScheduleKind>("interval");
  const [runAt, setRunAt] = createSignal("");
  const [intervalMinutes, setIntervalMinutes] = createSignal("60");
  const [timeOfDay, setTimeOfDay] = createSignal("09:00");
  const [weekday, setWeekday] = createSignal("1");
  const [triggerName, setTriggerName] = createSignal("");
  const [timeZone, setTimeZone] = createSignal(defaultTimeZone());

  const applySnapshot = (snapshot: ScheduledTasksResponse) => {
    setTasks(snapshot.tasks);
    setExecutions(snapshot.executions as unknown as ScheduledExecutionMap);
  };

  const load = async () => {
    if (!props.agentBridge?.getScheduledTasks) {
      setError(t("scheduled.unavailable"));
      return;
    }
    setLoading(true);
    try {
      applySnapshot(await props.agentBridge.getScheduledTasks());
      setError(undefined);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : t("scheduled.loadFailed"),
      );
    } finally {
      setLoading(false);
    }
  };

  onMount(() => {
    const folderPromise = props.agentBridge?.suggestNewSessionFolder?.();
    if (folderPromise) {
      void folderPromise.then((suggested) => {
        if (!cwd() && suggested) setCwd(suggested);
      });
    }
    void load();
    const unsubscribeTasks =
      props.agentBridge?.subscribeScheduledTasks?.(applySnapshot);
    const unsubscribeExecutions =
      props.agentBridge?.subscribeScheduledExecutions?.((execution) => {
        setExecutions((current) => ({
          ...current,
          [String(execution.taskId)]: [
            execution,
            ...(current[String(execution.taskId)] ?? []).filter(
              (item) => item.id !== execution.id,
            ),
          ].slice(0, 20),
        }));
      });
    onCleanup(() => {
      unsubscribeTasks?.();
      unsubscribeExecutions?.();
    });
  });

  const resetForm = () => {
    setEditingTaskId(undefined);
    setTitle("");
    setInstruction("");
    setKind("interval");
    setRunAt("");
    setIntervalMinutes("60");
    setTimeOfDay("09:00");
    setWeekday("1");
    setTriggerName("");
  };

  const editTask = (task: ScheduledTask) => {
    setEditingTaskId(task.id);
    setTitle(task.title);
    setInstruction(task.instruction);
    setCwd(task.cwd);
    setKind(task.schedule.kind);
    setRunAt(localDateTimeValue(task.schedule.runAt));
    setIntervalMinutes(String(task.schedule.intervalMinutes ?? 60));
    setTimeOfDay(task.schedule.timeOfDay ?? "09:00");
    setWeekday(String(task.schedule.weekday ?? 1));
    setTriggerName(task.schedule.trigger ?? "");
    setTimeZone(task.schedule.timeZone);
  };

  const buildSchedule = (): ScheduledTaskSchedule | undefined => {
    const zone = timeZone().trim();
    if (!zone) {
      setError(t("scheduled.timeZoneRequired"));
      return undefined;
    }
    switch (kind()) {
      case "once": {
        const date = new Date(runAt());
        if (!runAt() || Number.isNaN(date.getTime())) {
          setError(t("scheduled.runAtRequired"));
          return undefined;
        }
        return { kind: "once", runAt: date.toISOString(), timeZone: zone };
      }
      case "interval": {
        const minutes = Number(intervalMinutes());
        if (!Number.isInteger(minutes) || minutes < 1) {
          setError(t("scheduled.intervalRequired"));
          return undefined;
        }
        return { kind: "interval", intervalMinutes: minutes, timeZone: zone };
      }
      case "daily":
        return { kind: "daily", timeOfDay: timeOfDay(), timeZone: zone };
      case "weekly":
        return {
          kind: "weekly",
          timeOfDay: timeOfDay(),
          weekday: Number(weekday()),
          timeZone: zone,
        };
      case "trigger": {
        const trigger = triggerName().trim();
        if (!trigger) {
          setError(t("scheduled.triggerRequired"));
          return undefined;
        }
        return { kind: "trigger", trigger, timeZone: zone };
      }
    }
  };

  const save = async (event: SubmitEvent) => {
    event.preventDefault();
    const bridge = props.agentBridge;
    const schedule = buildSchedule();
    if (!schedule || !bridge) return;
    if (!title().trim() || !instruction().trim() || !cwd().trim()) {
      setError(t("scheduled.fieldsRequired"));
      return;
    }
    setSaving(true);
    try {
      const existingId = editingTaskId();
      const task = existingId
        ? await bridge.updateScheduledTask?.({
            taskId: existingId,
            title: title(),
            instruction: instruction(),
            cwd: cwd(),
            schedule,
          })
        : await bridge.createScheduledTask?.({
            title: title(),
            instruction: instruction(),
            cwd: cwd(),
            schedule,
          });
      if (!task) throw new Error(t("scheduled.unavailable"));
      setTasks((current) => [
        task,
        ...current.filter((item) => item.id !== task.id),
      ]);
      setError(undefined);
      resetForm();
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : t("scheduled.saveFailed"),
      );
    } finally {
      setSaving(false);
    }
  };

  const runTask = async (taskId: string) => {
    if (!props.agentBridge?.runScheduledTask) return;
    try {
      await props.agentBridge.runScheduledTask(taskId);
      await load();
      setError(undefined);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : t("scheduled.runFailed"),
      );
    }
  };

  const triggerTask = async (trigger: string) => {
    if (!props.agentBridge?.triggerScheduledTasks) return;
    try {
      await props.agentBridge.triggerScheduledTasks(trigger);
      await load();
      setError(undefined);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : t("scheduled.triggerFailed"),
      );
    }
  };

  const toggleTask = async (task: ScheduledTask) => {
    if (!props.agentBridge?.setScheduledTaskStatus) return;
    try {
      const updated = await props.agentBridge.setScheduledTaskStatus({
        taskId: task.id,
        status: task.status === "active" ? "paused" : "active",
      });
      setTasks((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setError(undefined);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : t("scheduled.saveFailed"),
      );
    }
  };

  const deleteTask = async (task: ScheduledTask) => {
    if (!props.agentBridge?.deleteScheduledTask) return;
    if (
      typeof window !== "undefined" &&
      !window.confirm(t("scheduled.confirmDelete"))
    ) {
      return;
    }
    try {
      await props.agentBridge.deleteScheduledTask(task.id);
      setTasks((current) => current.filter((item) => item.id !== task.id));
      setExecutions((current) => {
        const next = { ...current };
        delete next[String(task.id)];
        return next;
      });
      if (editingTaskId() === task.id) resetForm();
      setError(undefined);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : t("scheduled.deleteFailed"),
      );
    }
  };

  const scheduleSummary = (task: ScheduledTask): string => {
    const schedule = task.schedule;
    if (schedule.kind === "once")
      return t("scheduled.onceSummary", { at: formatDate(schedule.runAt) });
    if (schedule.kind === "interval")
      return t("scheduled.intervalSummary", {
        minutes: schedule.intervalMinutes ?? 0,
      });
    if (schedule.kind === "daily")
      return t("scheduled.dailySummary", { time: schedule.timeOfDay ?? "" });
    if (schedule.kind === "trigger")
      return t("scheduled.triggerSummary", { trigger: schedule.trigger ?? "" });
    return t("scheduled.weeklySummary", {
      weekday: schedule.weekday ?? 0,
      time: schedule.timeOfDay ?? "",
    });
  };

  const statusLabel = (status: ScheduledTask["status"]): string =>
    t(`scheduled.status.${status}`);

  return (
    <main class="scheduled-view" aria-labelledby="scheduled-title">
      <div class="scheduled-view__content">
        <PageHeader
          class="scheduled-view__header"
          description={t("scheduled.description")}
          eyebrow={t("scheduled.eyebrow")}
          id="scheduled-title"
          title={t("scheduled.title")}
        >
          <Button
            class="scheduled-view__refresh"
            disabled={loading()}
            size="sm"
            onClick={() => void load()}
          >
            {loading() ? t("scheduled.loading") : t("scheduled.refresh")}
          </Button>
        </PageHeader>

        <Show when={error()}>
          {(message) => (
            <p class="scheduled-view__error" role="alert">
              {message()}
            </p>
          )}
        </Show>

        <section
          class="scheduled-editor"
          aria-labelledby="scheduled-editor-title"
        >
          <div class="scheduled-card__header">
            <div>
              <h2 id="scheduled-editor-title">
                {editingTaskId()
                  ? t("scheduled.editTitle")
                  : t("scheduled.createTitle")}
              </h2>
              <p>{t("scheduled.editorDescription")}</p>
            </div>
            <Show when={editingTaskId()}>
              <button
                class="scheduled-link-button"
                type="button"
                onClick={resetForm}
              >
                {t("scheduled.cancelEdit")}
              </button>
            </Show>
          </div>
          <form class="scheduled-editor__form" onSubmit={save}>
            <label>
              <span>{t("scheduled.field.title")}</span>
              <input
                required
                value={title()}
                onInput={(event) => setTitle(event.currentTarget.value)}
              />
            </label>
            <label class="scheduled-editor__wide">
              <span>{t("scheduled.field.instruction")}</span>
              <textarea
                required
                rows={4}
                value={instruction()}
                onInput={(event) => setInstruction(event.currentTarget.value)}
              />
            </label>
            <label>
              <span>{t("scheduled.field.cwd")}</span>
              <input
                required
                value={cwd()}
                onInput={(event) => setCwd(event.currentTarget.value)}
              />
            </label>
            <label>
              <span>{t("scheduled.field.kind")}</span>
              <select
                value={kind()}
                onChange={(event) =>
                  setKind(event.currentTarget.value as ScheduleKind)
                }
              >
                <option value="once">{t("scheduled.kind.once")}</option>
                <option value="interval">{t("scheduled.kind.interval")}</option>
                <option value="daily">{t("scheduled.kind.daily")}</option>
                <option value="weekly">{t("scheduled.kind.weekly")}</option>
                <option value="trigger">{t("scheduled.kind.trigger")}</option>
              </select>
            </label>
            <Show when={kind() === "once"}>
              <label>
                <span>{t("scheduled.field.runAt")}</span>
                <input
                  type="datetime-local"
                  value={runAt()}
                  onInput={(event) => setRunAt(event.currentTarget.value)}
                />
              </label>
            </Show>
            <Show when={kind() === "interval"}>
              <label>
                <span>{t("scheduled.field.interval")}</span>
                <input
                  min="1"
                  step="1"
                  type="number"
                  value={intervalMinutes()}
                  onInput={(event) =>
                    setIntervalMinutes(event.currentTarget.value)
                  }
                />
              </label>
            </Show>
            <Show when={kind() === "daily" || kind() === "weekly"}>
              <label>
                <span>{t("scheduled.field.time")}</span>
                <input
                  type="time"
                  value={timeOfDay()}
                  onInput={(event) => setTimeOfDay(event.currentTarget.value)}
                />
              </label>
            </Show>
            <Show when={kind() === "weekly"}>
              <label>
                <span>{t("scheduled.field.weekday")}</span>
                <select
                  value={weekday()}
                  onChange={(event) => setWeekday(event.currentTarget.value)}
                >
                  <option value="1">{t("scheduled.weekday.monday")}</option>
                  <option value="2">{t("scheduled.weekday.tuesday")}</option>
                  <option value="3">{t("scheduled.weekday.wednesday")}</option>
                  <option value="4">{t("scheduled.weekday.thursday")}</option>
                  <option value="5">{t("scheduled.weekday.friday")}</option>
                  <option value="6">{t("scheduled.weekday.saturday")}</option>
                  <option value="0">{t("scheduled.weekday.sunday")}</option>
                </select>
              </label>
            </Show>
            <Show when={kind() === "trigger"}>
              <label>
                <span>{t("scheduled.field.trigger")}</span>
                <input
                  required
                  maxlength="256"
                  placeholder={t("scheduled.field.triggerPlaceholder")}
                  value={triggerName()}
                  onInput={(event) => setTriggerName(event.currentTarget.value)}
                />
              </label>
            </Show>
            <label>
              <span>{t("scheduled.field.timeZone")}</span>
              <input
                value={timeZone()}
                onInput={(event) => setTimeZone(event.currentTarget.value)}
              />
            </label>
            <div class="scheduled-editor__actions">
              <Button
                class="primary-button"
                disabled={saving()}
                type="submit"
                variant="primary"
              >
                {saving()
                  ? t("scheduled.saving")
                  : editingTaskId()
                    ? t("scheduled.save")
                    : t("scheduled.create")}
              </Button>
            </div>
          </form>
        </section>

        <section class="scheduled-list" aria-labelledby="scheduled-list-title">
          <div class="scheduled-card__header">
            <div>
              <h2 id="scheduled-list-title">{t("scheduled.listTitle")}</h2>
              <p>{t("scheduled.listDescription")}</p>
            </div>
            <span class="scheduled-count">{tasks().length}</span>
          </div>
          <Show
            when={tasks().length > 0}
            fallback={
              <EmptyState
                class="scheduled-empty"
                title={t("scheduled.empty")}
              />
            }
          >
            <div class="scheduled-list__items">
              <For each={tasks()}>
                {(task) => (
                  <article
                    class={`scheduled-task scheduled-task--${task.status}`}
                  >
                    <div class="scheduled-task__main">
                      <div class="scheduled-task__title-row">
                        <h3>{task.title}</h3>
                        <Badge
                          tone={
                            task.status === "error"
                              ? "danger"
                              : task.status === "active"
                                ? "success"
                                : "neutral"
                          }
                          class={`scheduled-status scheduled-status--${task.status}`}
                        >
                          {statusLabel(task.status)}
                        </Badge>
                      </div>
                      <p class="scheduled-task__instruction">
                        {task.instruction}
                      </p>
                      <p class="scheduled-task__meta">
                        <span>{scheduleSummary(task)}</span>
                        <span>
                          {t("scheduled.nextRun", {
                            at: formatDate(task.nextRunAt),
                          })}
                        </span>
                      </p>
                      <Show when={task.lastError}>
                        {(message) => (
                          <p class="scheduled-task__error">{message()}</p>
                        )}
                      </Show>
                      <Show
                        when={(executions()[String(task.id)] ?? []).length > 0}
                      >
                        <div class="scheduled-task__history">
                          <span>{t("scheduled.history")}</span>
                          <For
                            each={(executions()[String(task.id)] ?? []).slice(
                              0,
                              3,
                            )}
                          >
                            {(execution) => (
                              <span
                                class={`scheduled-history-item scheduled-history-item--${execution.status}`}
                              >
                                {t(`scheduled.execution.${execution.status}`)} ·{" "}
                                {formatDate(
                                  execution.finishedAt ?? execution.startedAt,
                                )}
                              </span>
                            )}
                          </For>
                        </div>
                      </Show>
                    </div>
                    <div class="scheduled-task__actions">
                      <button type="button" onClick={() => editTask(task)}>
                        {t("scheduled.edit")}
                      </button>
                      <button
                        type="button"
                        onClick={() => void runTask(task.id)}
                      >
                        {t("scheduled.runNow")}
                      </button>
                      <Show
                        when={
                          task.schedule.kind === "trigger" &&
                          task.schedule.trigger
                        }
                      >
                        {(trigger) => (
                          <button
                            type="button"
                            onClick={() => void triggerTask(trigger())}
                          >
                            {t("scheduled.trigger")}
                          </button>
                        )}
                      </Show>
                      <Show
                        when={
                          task.status === "active" ||
                          task.status === "paused" ||
                          task.status === "error"
                        }
                      >
                        <button
                          type="button"
                          onClick={() => void toggleTask(task)}
                        >
                          {task.status === "active"
                            ? t("scheduled.pause")
                            : t("scheduled.resume")}
                        </button>
                      </Show>
                      <button
                        class="scheduled-task__delete"
                        type="button"
                        onClick={() => void deleteTask(task)}
                      >
                        {t("scheduled.delete")}
                      </button>
                    </div>
                  </article>
                )}
              </For>
            </div>
          </Show>
        </section>
      </div>
    </main>
  );
}
