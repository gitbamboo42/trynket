// The only bridge between the web pages and the main process.
// (Plain CommonJS, because Electron's sandboxed preload scripts can be neither ES
// modules nor TypeScript. Its type is Bridge in types.ts.)

const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("trynket", {
  send: (channel, payload) => ipcRenderer.send(channel, payload),
  invoke: (channel, payload) => ipcRenderer.invoke(channel, payload),
  on: (channel, handler) => ipcRenderer.on(channel, (_event, payload) => handler(payload)),
  pathOf: (file) => webUtils.getPathForFile(file),
});
