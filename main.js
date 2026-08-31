const { app, BrowserWindow, shell } = require("electron");
const path = require("path");
const server = require("./server.js");

let win = null;
const port = 8675;
const baseUrl = "http://127.0.0.1:" + port;

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 760,
    minHeight: 520,
    backgroundColor: "#14161a",
    autoHideMenuBar: true,
    title: "Proxy Checker",
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadURL(baseUrl + "/");

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  win.on("closed", () => {
    win = null;
  });
}

app.whenReady().then(() => {
  server.initDataDir(app.getPath("userData"));
  server.start(port, () => {
    createWindow();
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  try {
    if (server && server.stop) server.stop();
  } catch (e) {}
});
