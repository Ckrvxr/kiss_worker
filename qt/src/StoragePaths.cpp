#include "StoragePaths.h"

#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QJsonDocument>
#include <QSaveFile>
#include <QSet>

#include "Jsonc.h"

namespace {

QString legacyConfigurationRoot(const QString &homePath) {
  return QDir(homePath).filePath(QStringLiteral(".config/kiss_worker_beta"));
}

QString legacyDataRoot(const QString &homePath) {
  return QDir(homePath).filePath(
      QStringLiteral(".local/share/kiss_worker_beta"));
}

bool ensurePrivateDirectory(const QString &path, QString *error) {
  const QFileInfo pathInfo(path);
  if (path.isEmpty() || !pathInfo.isAbsolute() ||
      (pathInfo.exists() && pathInfo.isSymLink()) ||
      !QDir().mkpath(path) || !QFileInfo(path).isDir()) {
    if (error) *error = QStringLiteral("Storage directory is unavailable.");
    return false;
  }

  const QString canonicalPath = QFileInfo(path).canonicalFilePath();
  const QFile::Permissions permissions =
      QFile::ReadOwner | QFile::WriteOwner | QFile::ExeOwner;
  if (canonicalPath.isEmpty() ||
      !QFile::setPermissions(canonicalPath, permissions)) {
    if (error) *error = QStringLiteral("Cannot secure storage directory.");
    return false;
  }
  return true;
}

bool copyFileIfAbsent(const QString &sourcePath, const QString &targetPath,
                     QString *error) {
  const QFileInfo sourceInfo(sourcePath);
  if (!sourceInfo.exists()) return true;
  if (!sourceInfo.isFile() || sourceInfo.isSymLink()) {
    if (error) *error = QStringLiteral("Legacy storage contains an unsupported file.");
    return false;
  }

  const QFileInfo targetInfo(targetPath);
  if (targetInfo.isSymLink()) {
    if (error) *error = QStringLiteral("Storage migration target is a symlink.");
    return false;
  }
  if (targetInfo.exists()) {
    if (!targetInfo.isFile()) {
      if (error) *error = QStringLiteral("Storage migration target is not a file.");
      return false;
    }
    return true;
  }

  if (!QFile::copy(sourcePath, targetPath)) {
    if (error) *error = QStringLiteral("Cannot copy legacy storage file.");
    return false;
  }
  QFile::setPermissions(targetPath,
                        QFile::ReadOwner | QFile::WriteOwner);
  return true;
}

bool copyFilesToDirectory(const QString &sourceRoot, const QString &targetRoot,
                          const QSet<QString> &excludedNames, QString *error) {
  const QFileInfo sourceInfo(sourceRoot);
  if (!sourceInfo.exists()) return true;
  if (!sourceInfo.isDir() || sourceInfo.isSymLink() ||
      !ensurePrivateDirectory(targetRoot, error)) {
    if (error) *error = QStringLiteral("Legacy storage directory is invalid.");
    return false;
  }

  const QDir sourceDirectory(sourceRoot);
  const QFileInfoList files = sourceDirectory.entryInfoList(
      QDir::Files | QDir::Hidden | QDir::System | QDir::NoDotAndDotDot,
      QDir::Name);
  for (const QFileInfo &file : files) {
    if (excludedNames.contains(file.fileName()) || file.fileName() == ".DS_Store")
      continue;
    if (!copyFileIfAbsent(file.filePath(),
                          QDir(targetRoot).filePath(file.fileName()), error)) {
      return false;
    }
  }
  return true;
}

bool migrateSessionIndex(const QString &legacyDataRoot,
                         const QString &uiDataRoot, QString *error) {
  const QString sourcePath = QDir(legacyDataRoot).filePath("tasks.json");
  const QFileInfo sourceInfo(sourcePath);
  if (!sourceInfo.exists()) return true;

  const QString targetPath = QDir(uiDataRoot).filePath("tasks.jsonc");
  const QFileInfo targetInfo(targetPath);
  if (targetInfo.exists()) {
    if (!targetInfo.isFile() || targetInfo.isSymLink()) {
      if (error)
        *error = QStringLiteral("Session index target is not a regular file.");
      return false;
    }
    return true;
  }

  const QString backupPath = sourcePath + ".bak";
  if (!copyFileIfAbsent(sourcePath, backupPath, error)) return false;

  QFile sourceFile(sourcePath);
  if (!sourceFile.open(QIODevice::ReadOnly)) {
    if (error) *error = QStringLiteral("Cannot read legacy session index.");
    return false;
  }
  QJsonDocument document;
  if (!KissWorkerJsonc::parse(sourceFile.readAll(), &document, error) ||
      !document.isObject()) {
    if (error && error->isEmpty())
      *error = QStringLiteral("Legacy session index is invalid.");
    return false;
  }

  const QByteArray contents = KissWorkerJsonc::toJsonc(document);
  QSaveFile targetFile(targetPath);
  if (!targetFile.open(QIODevice::WriteOnly) ||
      targetFile.write(contents) != contents.size() || !targetFile.commit()) {
    if (error) *error = QStringLiteral("Cannot write migrated session index.");
    return false;
  }
  QFile::setPermissions(targetPath, QFile::ReadOwner | QFile::WriteOwner);
  return true;
}

}  // namespace

namespace KissWorkerStorage {

StorageRoots roots(const QString &homePath) {
  const QString configurationRoot =
      QDir(homePath).filePath(QStringLiteral(".config/kiss_worker_beta"));
  const QString dataRoot =
      QDir(homePath).filePath(QStringLiteral(".local/share/kiss_worker_beta"));
  return {
      QDir(configurationRoot).filePath(QStringLiteral("ui")),
      QDir(dataRoot).filePath(QStringLiteral("ui")),
      QDir(configurationRoot).filePath(QStringLiteral("pi")),
      QDir(dataRoot).filePath(QStringLiteral("pi")),
  };
}

bool migrateLegacyStorage(const QString &homePath,
                          const StorageRoots &storageRoots, QString *error) {
  if (error) error->clear();
  const QStringList roots = {
      storageRoots.uiConfigurationRoot,
      storageRoots.uiDataRoot,
      storageRoots.piConfigurationRoot,
      storageRoots.piDataRoot,
  };
  for (const QString &path : roots) {
    if (!ensurePrivateDirectory(path, error)) return false;
  }

  const QSet<QString> nestedRoots = {QStringLiteral("ui"),
                                     QStringLiteral("pi")};
  if (!copyFilesToDirectory(legacyConfigurationRoot(homePath),
                            storageRoots.piConfigurationRoot, nestedRoots,
                            error) ||
      !copyFilesToDirectory(legacyDataRoot(homePath),
                            storageRoots.piDataRoot,
                            {QStringLiteral("tasks.json"),
                             QStringLiteral("tasks.json.bak")},
                            error)) {
    return false;
  }

  return migrateSessionIndex(legacyDataRoot(homePath),
                             storageRoots.uiDataRoot, error);
}

}  // namespace KissWorkerStorage
