#pragma once

#include <memory>

#include <QJsonArray>
#include <QJsonObject>
#include <QObject>
#include <QProcess>
#include <QSet>
#include <QString>

#include "PiControlProcess.h"
#include "PiLaunchOptions.h"
#include "StoragePaths.h"

class AgentBridge : public QObject {
  Q_OBJECT

 public:
  explicit AgentBridge(const QString &piProgram,
                       const KissWorkerStorage::StorageRoots &storageRoots,
                       QObject *parent = nullptr);
  AgentBridge(const QString &piProgram,
              const KissWorkerStorage::StorageRoots &storageRoots,
              const PiLaunchOptions &launchOptions,
              QObject *parent = nullptr);
  ~AgentBridge() override;

 public slots:
  QJsonObject listSessions() const;
  bool saveSession(const QString &sessionId, const QString &title,
               const QString &prompt, const QString &folderPath);
  QJsonObject loadSettings() const;
  bool saveSettings(const QJsonObject &settings);
  bool deleteSession(const QString &sessionId);
  void openSession(const QString &projectPath, const QString &sessionId);
  void openSessionWithModel(const QString &projectPath, const QString &sessionId,
                            const QString &provider, const QString &model,
                            const QString &thinkingLevel);
  bool prompt(const QString &sessionId, const QString &message,
              const QString &turnId = {});
  bool setModel(const QString &sessionId, const QString &provider,
                const QString &model);
  bool setThinkingLevel(const QString &sessionId, const QString &level);
  bool abort(const QString &sessionId);
  void close(const QString &sessionId);
  QString pickProjectDirectory();
  QString suggestNewSessionFolder() const;
  void getModelCatalog(const QString &requestId,
                       const QString &providerId = QString());
  void addBuiltinProvider(const QString &requestId, const QString &providerId);
  void setProviderApiKey(const QString &requestId, const QString &providerId,
                         const QString &apiKey);
  void loginProvider(const QString &requestId, const QString &providerId);
  void logoutProvider(const QString &requestId, const QString &providerId);
  void saveCustomProvider(const QString &requestId, const QJsonObject &config);
  void deleteCustomProvider(const QString &requestId,
                            const QString &providerId);
  void setProviderEnabled(const QString &requestId, const QString &providerId,
                          bool enabled);
  void setProviderOrder(const QString &requestId,
                        const QJsonArray &providerIds);
  void saveModel(const QString &requestId, const QJsonObject &config);
  void setModelEnabled(const QString &requestId, const QString &providerId,
                       const QString &modelId, bool enabled);

 signals:
  void sessionReady(const QString &sessionId, const QString &projectPath,
                    const QJsonObject &history);
  void agentEvent(const QJsonObject &event);
  void agentError(const QString &sessionId, const QString &code,
                  const QString &message);
  void sessionClosed(const QString &sessionId);
  void modelResponse(const QString &requestId, const QJsonObject &response);
  void modelAuthEvent(const QString &requestId, const QJsonObject &event);

 private slots:
  void handleNodeObject(const QJsonObject &object);
  void handleParserError(const QString &message);
  void handleProcessError(const QString &message);
  void handleProcessFinished(int exitCode, QProcess::ExitStatus status);
  void handleModelObject(const QJsonObject &object);

 private:
  bool hasSession(const QString &sessionId) const;
  bool ensurePrivateDirectories(QString *agentDir, QString *sessionDir,
                                QString *error) const;
  void emitError(const QString &sessionId, const QString &code,
                 const QString &message);
  void clearSession();
  QString sessionIndexPath() const;
  QString findPiSessionFile(const QString &sessionId) const;
  bool readSessionIndex(QJsonArray *sessions, QString *error) const;
  bool writeSessionIndex(const QJsonArray &sessions, QString *error) const;
  bool ensureNodeProcess(QString *error);
  void sendNodeCommand(const QString &requestId, const QJsonObject &command);
  bool validModelRequest(const QString &requestId) const;
  bool validModelProvider(const QString &providerId) const;
  QString settingsPath() const;
  bool readSettings(QJsonObject *settings, QString *error) const;
  bool writeSettings(const QJsonObject &settings, QString *error) const;
  void openSessionInternal(const QString &projectPath,
                           const QString &requestedSessionId,
                           const PiLaunchOptions &sessionOptions);

  QString piProgram_;
  KissWorkerStorage::StorageRoots storageRoots_;
  PiLaunchOptions launchOptions_;
  QString activeSessionId_;
  QString activeProjectPath_;
  QJsonObject sessionHistory_;
  bool sessionReady_ = false;
  bool currentTurnErrorReported_ = false;
  bool stoppingIntentionally_ = false;
  quint64 promptSequence_ = 0;
  QSet<QString> seenAgentEventIds_;
  std::unique_ptr<PiControlProcess> process_;
};
