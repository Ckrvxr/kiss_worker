#pragma once

#include <memory>

#include <QJsonArray>
#include <QJsonObject>
#include <QObject>
#include <QProcess>

#include "PiProcess.h"

class AgentBridge : public QObject {
  Q_OBJECT

 public:
  explicit AgentBridge(const QString &piProgram,
                       const QString &configurationRoot,
                       const QString &dataRoot,
                       QObject *parent = nullptr);
  AgentBridge(const QString &piProgram, const QString &configurationRoot,
              const QString &dataRoot,
              const PiLaunchOptions &launchOptions,
              QObject *parent = nullptr);
  ~AgentBridge() override;

 public slots:
  QJsonObject listTasks() const;
  bool saveTask(const QString &taskId, const QString &title,
               const QString &prompt, const QString &folderPath);
  void openProjectSession(const QString &projectPath);
  bool prompt(const QString &sessionId, const QString &message);
  bool abort(const QString &sessionId);
  void close(const QString &sessionId);
  QString pickProjectDirectory();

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
  QString projectSessionId(const QString &projectPath) const;
  void emitError(const QString &sessionId, const QString &code,
                 const QString &message);
  void maybeMarkSessionReady();
  void clearSession();
  QString taskIndexPath() const;
  bool readTaskIndex(QJsonArray *tasks, QString *error) const;
  bool writeTaskIndex(const QJsonArray &tasks, QString *error) const;

  QString piProgram_;
  QString configurationRoot_;
  QString dataRoot_;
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
