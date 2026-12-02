# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

from pathlib import Path
import runpy
runpy.run_path(str(Path(__file__).with_name("viewport_ui.py")),run_name="__main__")
