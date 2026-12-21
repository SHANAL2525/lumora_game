import "./styles/main.css";
import { Game } from "./Game";

const canvas = document.getElementById("game-canvas") as HTMLCanvasElement | null;
const uiRoot = document.getElementById("ui-layer");

if (canvas && uiRoot) {
  const game = new Game(canvas, uiRoot);
  void game.init();

  window.addEventListener("beforeunload", () => {
    game.dispose();
  });
}
