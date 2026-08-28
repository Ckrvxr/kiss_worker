#pragma once

#include <QString>

namespace KissWorkerStorage {

struct StorageRoots {
  QString uiConfigurationRoot;
  QString uiDataRoot;
  QString piConfigurationRoot;
  QString piDataRoot;
};

StorageRoots roots(const QString &homePath);
bool migrateLegacyStorage(const QString &homePath, const StorageRoots &roots,
                          QString *error = nullptr);

}  // namespace KissWorkerStorage
