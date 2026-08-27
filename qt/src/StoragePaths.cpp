#include "StoragePaths.h"

#include <QDir>

namespace KissWorkerStorage {

QString configurationRoot(const QString &homePath) {
  return QDir(homePath).filePath(QStringLiteral(".config/kiss_worker_beta"));
}

QString dataRoot(const QString &homePath) {
  return QDir(homePath).filePath(
      QStringLiteral(".local/share/kiss_worker_beta"));
}

}  // namespace KissWorkerStorage
