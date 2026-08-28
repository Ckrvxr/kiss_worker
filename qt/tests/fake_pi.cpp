#include <QCoreApplication>
#include <QDir>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QTextStream>

namespace {

void writeEvent(QTextStream &output, const QJsonObject &event) {
  output << QJsonDocument(event).toJson(QJsonDocument::Compact) << '\n';
  output.flush();
}

}  // namespace

int main(int argc, char **argv) {
  QCoreApplication app(argc, argv);
  QTextStream output(stdout);
  QTextStream input(stdin);
  const QStringList arguments = QCoreApplication::arguments();
  const int sessionIdIndex = arguments.indexOf(QStringLiteral("--session-id"));
  const QString sessionId =
      sessionIdIndex >= 0 && sessionIdIndex + 1 < arguments.size()
          ? arguments.at(sessionIdIndex + 1)
          : QString();
  const int providerIndex = arguments.indexOf(QStringLiteral("--provider"));
  const int modelIndex = arguments.indexOf(QStringLiteral("--model"));
  const QString model = modelIndex >= 0 && modelIndex + 1 < arguments.size()
                            ? arguments.at(modelIndex + 1)
                            : QString();
  bool modelConfigured =
      model != QStringLiteral("__fake_requires_model_setup__");

  if (model != QStringLiteral("__fake_omit_session_event__")) {
    writeEvent(output, {
                           {"type", "session"},
                           {"id", sessionId.isEmpty() ? QString("fake-session") : sessionId},
                           {"cwd", QDir::currentPath()},
                           {"home", qEnvironmentVariable("HOME")},
                           {"agentDir", qEnvironmentVariable("PI_CODING_AGENT_DIR")},
                           {"sessionDir", qEnvironmentVariable("PI_CODING_AGENT_SESSION_DIR")},
                           {"sessionId", sessionId},
                           {"provider", providerIndex >= 0 && providerIndex + 1 < arguments.size()
                                            ? arguments.at(providerIndex + 1)
                                            : QString()},
                           {"model", model},
                           {"thinking", arguments.contains(QStringLiteral("--thinking"))
                                            ? arguments.at(arguments.indexOf(QStringLiteral("--thinking")) + 1)
                                            : QString()},
                           {"openrouterApiKeyPresent",
                            !qEnvironmentVariable("OPENROUTER_API_KEY").isEmpty()},
                           {"kissWorkerApiKeyPresent",
                            !qEnvironmentVariable("KISS_WORKER_PI_API_KEY")
                                 .isEmpty()},
                           {"arguments", QJsonArray::fromStringList(arguments)},
                         });
  }

  QString line;
  while (input.readLineInto(&line)) {
    const QJsonDocument document = QJsonDocument::fromJson(line.toUtf8());
    if (!document.isObject()) continue;

    const QJsonObject command = document.object();
    const QString type = command.value("type").toString();
    if (type == "set_model") {
      if (command.value("modelId").toString() == model)
        modelConfigured = true;
      writeEvent(output, {{"type", "response"},
                          {"command", "set_model"},
                          {"success", modelConfigured}});
    } else if (type == "set_thinking_level") {
      writeEvent(output, {{"type", "response"},
                          {"command", "set_thinking_level"},
                          {"success", true}});
    } else if (type == "get_messages") {
      if (!modelConfigured) {
        writeEvent(output, {{"type", "response"},
                            {"command", "get_messages"},
                            {"success", false},
                            {"error", "model setup required"}});
        continue;
      }
      writeEvent(output,
                 {{"type", "response"},
                  {"command", "get_messages"},
                  {"success", true},
                  {"data",
                   QJsonObject{
                       {"messages",
                        QJsonArray{
                            QJsonObject{{"role", "user"},
                                        {"content", "历史问题"}},
                            QJsonObject{
                                {"role", "assistant"},
                                {"content",
                                 QJsonArray{
                                     QJsonObject{{"type", "text"},
                                                 {"text", "历史回答"}},
                                     QJsonObject{{"type", "toolCall"},
                                                 {"id", "call-1"},
                                                 {"name", "read"},
                                                 {"arguments", QJsonObject{}}},
                                 }},
                                {"stopReason", "stop"},
                            },
                            QJsonObject{{"role", "toolResult"},
                                        {"toolCallId", "call-1"},
                                        {"toolName", "read"},
                                        {"content",
                                         QJsonArray{QJsonObject{
                                             {"type", "text"},
                                             {"text", "历史内容"}}}},
                                        {"isError", false}},
                            QJsonObject{{"role", "assistant"},
                                        {"content", QJsonArray{}},
                                        {"stopReason", "error"},
                                        {"errorMessage", "历史错误"},
                                        },
                        }},
                   }}});
    } else if (type == "prompt") {
      writeEvent(output, {{"type", "agent_start"}});
      if (command.value("message").toString() == "emit error") {
        writeEvent(output,
                   {{"type", "message_end"},
                    {"message", QJsonObject{{"role", "assistant"},
                                               {"content", QJsonArray{}},
                                               {"stopReason", "error"},
                                               {"errorMessage", "fake model error"}}}});
        writeEvent(output,
                   {{"type", "turn_end"},
                    {"message", QJsonObject{{"role", "assistant"},
                                               {"content", QJsonArray{}},
                                               {"stopReason", "error"},
                                               {"errorMessage", "fake model error"}}}});
        writeEvent(output, {{"type", "agent_end"}});
        continue;
      }
      writeEvent(output, {
                             {"type", "message_update"},
                             {"assistantMessageEvent",
                              QJsonObject{{"type", "text_delta"},
                                          {"delta", "fake response"}}},
                           });
      writeEvent(output, {{"type", "agent_end"}});
    } else if (type == "abort") {
      writeEvent(output, {{"type", "agent_end"}});
    }
  }

  return 0;
}
