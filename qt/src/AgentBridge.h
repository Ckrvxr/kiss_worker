#pragma once

#include <memory>

#include <QJsonArray>
#include <QJsonObject>
#include <QObject>
#include <QProcess>

#include "PiProcess.h"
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
  bool deleteSession(const QString &sessionId);
  void openSession(const QString &projectPath, const QString &sessionId);
  bool prompt(const QString &sessionId, const QString &message);
  bool abort(const QString &sessionId);
  void close(const QString &sessionId);
  QString pickProjectDirectory();
  QString suggestNewSessionFolder() const;

 signals:
  void sessionReady(const QString &sessionId, const QString &projectPath,
                    const QJsonObject &history);
  void agentEvent(const QJsonObject &event);
  void agentError(const QString &sessionId, const QString &code,
                  const QString &message);
  void sessionClosed(const QString &sessionId);

 private slots:
  void handlePiObject(const QJsonObject &object);
  void handleParserError(const QString &message);
  void handleProcessError(const QString &message);
  void handleProcessFinished(int exitCode, QProcess::ExitStatus status);

 private:
  bool hasSession(const QString &sessionId) const;
  bool ensurePrivateDirectories(QString *agentDir, QString *sessionDir,
                                QString *error) const;
  void emitError(const QString &sessionId, const QString &code,
                 const QString &message);
  void maybeMarkSessionReady();
  void clearSession();
  QString sessionIndexPath() const;
  QString findPiSessionFile(const QString &sessionId) const;
  bool readSessionIndex(QJsonArray *sessions, QString *error) const;
  bool writeSessionIndex(const QJsonArray &sessions, QString *error) const;

  QString piProgram_;
  KissWorkerStorage::StorageRoots storageRoots_;
  PiLaunchOptions launchOptions_;
  QString activeSessionId_;
  QString activeProjectPath_;
  QJsonObject sessionHistory_;
  bool sessionReady_ = false;
  bool historyResponseReceived_ = false;
  int pendingSessionSetupResponses_ = 0;
  bool currentTurnErrorReported_ = false;
  bool stoppingIntentionally_ = false;
  std::unique_ptr<PiProcess> process_;
};
