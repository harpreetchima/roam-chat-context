// Local CLI for the helper. Only a random slot identifier crosses argv.
// Never update another slot or put the graph name or key into metadata.
import Foundation
import Security

let args = CommandLine.arguments
guard args.count == 3, let slot = UUID(uuidString: args[2]) else { exit(2) }
var query: [CFString: Any] = [
    kSecClass: kSecClassGenericPassword,
    kSecAttrService: "roam-chat-context-v2",
    kSecAttrAccount: slot.uuidString.lowercased(),
    kSecAttrSynchronizable: false
]

switch args[1] {
case "store":
    let token = FileHandle.standardInput.readDataToEndOfFile()
    guard !token.isEmpty, token.count <= 2048 else { exit(2) }
    query[kSecValueData] = token
    query[kSecAttrLabel] = "Roam Chat Context"
    guard SecItemAdd(query as CFDictionary, nil) == errSecSuccess else { exit(1) }
case "lookup":
    guard isatty(STDOUT_FILENO) == 0 else { exit(2) }
    query[kSecReturnData] = true
    query[kSecMatchLimit] = kSecMatchLimitOne
    var result: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
          let token = result as? Data else { exit(1) }
    FileHandle.standardOutput.write(token)
case "clear":
    let status = SecItemDelete(query as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else { exit(1) }
default:
    exit(2)
}
