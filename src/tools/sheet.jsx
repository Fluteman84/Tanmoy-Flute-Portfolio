import { createRoot } from "react-dom/client";
import "../index.css";
import "../site.css";
import "../../css/style.css";
import "../../css/responsive.css";
import "../../css/notes.css";
import "./tool-theme.css";
import { SheetWorkspace } from "./sheet-workspace";

createRoot(document.getElementById("root")).render(
  <>
    <a className="skip-link" href="#workspace">
      Skip to workspace
    </a>
    <SheetWorkspace />
  </>
);
