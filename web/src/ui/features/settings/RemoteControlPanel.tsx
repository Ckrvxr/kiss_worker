import { For, Show, createEffect, createSignal } from "solid-js";
import * as QRCode from "qrcode";
import type {
  AgentClient,
  AgentSettings,
  RemotePairingResponse,
  RemoteStatus,
} from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";

type PanelState = "loading" | "ready" | "error";

export function RemoteControlPanel(props: {
  agentBridge?: AgentClient;
  settings?: AgentSettings;
}) {
  const { t } = useI18n();
  const [state, setState] = createSignal<PanelState>("loading");
  const [status, setStatus] = createSignal<RemoteStatus>();
  const [pairing, setPairing] = createSignal<RemotePairingResponse>();
  const [qr, setQr] = createSignal("");
  const [message, setMessage] = createSignal("");
  const [editingDeviceId, setEditingDeviceId] = createSignal<string>();
  const [editingName, setEditingName] = createSignal("");

  const load = async () => {
    setState("loading");
    try {
      if (!props.agentBridge?.getRemoteStatus) {
        throw new Error("Remote control bridge is unavailable");
      }
      setStatus(await props.agentBridge.getRemoteStatus());
      setState("ready");
    } catch {
      setState("error");
    }
  };

  const createPairing = async () => {
    setMessage("");
    try {
      if (!props.agentBridge?.createRemotePairing) {
        throw new Error("Remote pairing bridge is unavailable");
      }
      const next = await props.agentBridge.createRemotePairing();
      setPairing(next);
      setQr(
        await QRCode.toDataURL(next.pairingUrl, {
          errorCorrectionLevel: "M",
          margin: 2,
          width: 280,
        }),
      );
      setMessage(t("settings.remoteControl.pairingCreated"));
    } catch {
      setMessage(t("settings.remoteControl.pairingFailed"));
    }
  };

  const revoke = async (deviceId: string) => {
    try {
      if (!props.agentBridge?.revokeRemoteDevice) {
        throw new Error("Remote device bridge is unavailable");
      }
      setStatus(await props.agentBridge.revokeRemoteDevice(deviceId));
    } catch {
      setMessage(t("settings.remoteControl.deviceActionFailed"));
    }
  };

  const beginRename = (deviceId: string, name: string) => {
    setEditingDeviceId(deviceId);
    setEditingName(name);
    setMessage("");
  };

  const cancelRename = () => {
    setEditingDeviceId(undefined);
    setEditingName("");
  };

  const rename = async (deviceId: string) => {
    const name = editingName().trim();
    if (!name) {
      setMessage(t("settings.remoteControl.invalidName"));
      return;
    }
    try {
      if (!props.agentBridge?.renameRemoteDevice) {
        throw new Error("Remote device bridge is unavailable");
      }
      setStatus(await props.agentBridge.renameRemoteDevice({ deviceId, name }));
      cancelRename();
      setMessage(t("settings.remoteControl.renamed"));
    } catch {
      setMessage(t("settings.remoteControl.deviceActionFailed"));
    }
  };

  const copyPairing = async () => {
    const value = pairing()?.pairingUrl;
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setMessage(t("settings.remoteControl.copied"));
    } catch {
      setMessage(t("settings.remoteControl.copyFailed"));
    }
  };

  createEffect(() => {
    props.settings;
    void load();
  });

  return (
    <section
      aria-busy={state() === "loading"}
      aria-labelledby="settings-remote-control-title"
      class="settings-remote-control"
    >
      <div class="settings-remote-control__toolbar">
        <div>
          <h3 id="settings-remote-control-title">
            {t("settings.remoteControl.title")}
          </h3>
          <p>{t("settings.remoteControl.description")}</p>
        </div>
        <button
          class="settings-action"
          disabled={state() === "loading"}
          type="button"
          onClick={() => void load()}
        >
          {t("settings.remoteControl.refresh")}
        </button>
      </div>

      <Show when={state() === "error"}>
        <p class="settings-remote-control__error" role="alert">
          {t("settings.remoteControl.requestFailed")}
        </p>
      </Show>
      <Show when={status()}>
        {(current) => (
          <>
            <dl class="settings-remote-control__facts">
              <div>
                <dt>{t("settings.remoteControl.state")}</dt>
                <dd>{t(`settings.remoteControl.states.${current().state}`)}</dd>
              </div>
              <div>
                <dt>{t("settings.remoteControl.endpoint")}</dt>
                <dd>
                  <code>
                    {current().endpoint ??
                      t("settings.remoteControl.notAvailable")}
                  </code>
                </dd>
              </div>
              <div>
                <dt>{t("settings.remoteControl.easytier")}</dt>
                <dd>
                  {current().easytierAvailable
                    ? t("settings.remoteControl.available")
                    : t("settings.remoteControl.unavailable")}
                </dd>
              </div>
            </dl>
            <Show when={current().message}>
              {(hint) => <p class="settings-remote-control__hint">{hint()}</p>}
            </Show>
            <button
              class="settings-action settings-action--primary"
              disabled={!current().pairingAvailable}
              type="button"
              onClick={() => void createPairing()}
            >
              {t("settings.remoteControl.createPairing")}
            </button>
            <Show when={pairing() && qr()}>
              <div class="settings-remote-control__pairing">
                <img alt={t("settings.remoteControl.qrAlt")} src={qr()} />
                <code>{pairing()!.pairingUrl}</code>
                <div>
                  <button
                    class="settings-action"
                    type="button"
                    onClick={() => void copyPairing()}
                  >
                    {t("settings.remoteControl.copy")}
                  </button>
                </div>
                <p>
                  {t("settings.remoteControl.expiry", {
                    expiresAt: pairing()!.expiresAt,
                  })}
                </p>
              </div>
            </Show>
            <Show when={message()}>
              <p
                aria-live="polite"
                class="settings-remote-control__message"
                role="status"
              >
                {message()}
              </p>
            </Show>
            <div class="settings-remote-control__devices">
              <h4>{t("settings.remoteControl.devices")}</h4>
              <Show
                when={current().devices.length > 0}
                fallback={<p>{t("settings.remoteControl.noDevices")}</p>}
              >
                <ul>
                  <For each={current().devices}>
                    {(device) => (
                      <li>
                        <span>
                          <strong>{device.name}</strong>
                          <small>
                            {device.platform} ·{" "}
                            {t(
                              `settings.remoteControl.deviceStates.${device.status}`,
                            )}
                          </small>
                        </span>
                        <Show
                          when={editingDeviceId() === device.id}
                          fallback={
                            <div class="settings-remote-control__device-actions">
                              <button
                                class="settings-action"
                                type="button"
                                onClick={() =>
                                  beginRename(device.id, device.name)
                                }
                              >
                                {t("settings.remoteControl.rename")}
                              </button>
                              <button
                                class="settings-action"
                                type="button"
                                onClick={() => void revoke(device.id)}
                              >
                                {t("settings.remoteControl.revoke")}
                              </button>
                            </div>
                          }
                        >
                          <div class="settings-remote-control__rename">
                            <label>
                              <span class="sr-only">
                                {t("settings.remoteControl.rename")}
                              </span>
                              <input
                                aria-label={t("settings.remoteControl.rename")}
                                maxlength="128"
                                type="text"
                                value={editingName()}
                                onInput={(event) =>
                                  setEditingName(event.currentTarget.value)
                                }
                                onKeyDown={(event) => {
                                  if (event.key === "Enter")
                                    void rename(device.id);
                                  if (event.key === "Escape") cancelRename();
                                }}
                              />
                            </label>
                            <button
                              class="settings-action settings-action--primary"
                              type="button"
                              onClick={() => void rename(device.id)}
                            >
                              {t("settings.remoteControl.saveName")}
                            </button>
                            <button
                              class="settings-action"
                              type="button"
                              onClick={cancelRename}
                            >
                              {t("settings.remoteControl.cancel")}
                            </button>
                          </div>
                        </Show>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </div>
          </>
        )}
      </Show>
    </section>
  );
}
