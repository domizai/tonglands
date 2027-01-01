# Tonglands

![Screenshot of Tonglands](assets/tonglands.jpg)

A small world full of little beings trying to survive. They are called Tonglings. Each one is unique, with a name, a voice, a body, a character and a memory of its own. Nobody gives them a goal. They decide for themselves what to do next (whatever the world allows). Children inherit traits from their parents, but their genes can mutate as well.

The world is alive and constantly changing. Rivers flow and freeze, plants grow, fires spread, wild animals roam the land, and after summer comes winter. You can just watch, or step into the world as one of them, talk to them, befriend them and help them survive.

You can try it online [here on GitHub](https://domizai.github.io/tonglands/), or run it locally, following the instructions below. For the Tonglings to think, you need either a [local model](#use-a-local-model) or an [API key](#connect-to-openai-or-anthropic) from OpenAI or Anthropic.

Worlds are kept in your browser. They save themselves every five minutes and when you leave the page, and the next time you go on where you left off. If you clear your browser's data, they are gone.


# Run it locally

There are three ways to run Tonglands locally:

- [With Docker](#with-docker), this only requires Docker.
- [Without Docker](#without-docker), this requires Node.js and uv.
- [In the browser alone](#in-the-browser-alone), this only requires Node.js.

A world keeps running when you close the page. But it is only saved while a page is open. If you stop Tonglands without one, everything since you closed the page is lost. To let a world run on its own for long, set `keep_in = "folder"` in `config/default.toml`, then worlds are saved as files in the folder `saves/`, with or without a page.


## With Docker

Build and run it for the first time, and after every update:

```sh
docker compose up --build
```

Subsequent runs:

```sh
docker compose up
```

Then open http://localhost:8765 and press **Play**.


## Without Docker

You need [uv](https://docs.astral.sh/uv/getting-started/installation/), which gets the right Python by itself, and [Node.js](https://nodejs.org) 22.12 or later. Install everything and build the page, once and after every update:

```sh
uv sync
npm --prefix frontend ci
npm --prefix frontend run build
```

Start Tonglands:

```sh
uv run tonglands --pages frontend/dist
```

Then open http://localhost:8765.

You also can run the simulation and the page separately, each in its own terminal. First start the simulation:

```sh
uv run tonglands
```

Then start the page:

```sh
npm --prefix frontend run dev
```

Then open http://localhost:5173.


## In the browser alone

This runs the whole simulation in the browser. You need [Node.js](https://nodejs.org) 22.12 or later. Install everything the page needs, such as three.js, SolidJS and Vite:

```sh
npm --prefix frontend ci
```

Start the server:

```sh
npm --prefix frontend run dev:browser
```

Then open http://localhost:5174 and press **Play**.


# Choose a model

Tonglands can use open-weight models or paid models (GPT-6 Luna from OpenAI or Haiku 5.5 from Anthropic) to think. You can connect an open-weight model and paid models at the same time. When a new world is created, each Tongling is given one of them at random. The model can be changed at any time in the interface.


## Use a local model

Tonglands can talk to [llama.cpp](https://github.com/ggml-org/llama.cpp), which runs beside it, also if you use Docker.

**1.** Install llama.cpp. On a Mac or Linux with [Homebrew](https://brew.sh):

```sh
brew install llama.cpp
```

On Windows:

```sh
winget install llama.cpp
```

There are [other ways](https://github.com/ggml-org/llama.cpp/blob/master/docs/install.md), too.

**2.** Download an open-weight model into the folder `models/`. See the list of open-weight models below. Gemma 4 26B-A4B is a good start:

```sh
mkdir -p models
curl -L -o models/gemma-4-26B-A4B-it-UD-Q4_K_M.gguf https://huggingface.co/unsloth/gemma-4-26B-A4B-it-GGUF/resolve/main/gemma-4-26B-A4B-it-UD-Q4_K_M.gguf
```

**3.** Start the model and leave it running:

```sh
llama-server -m models/gemma-4-26B-A4B-it-UD-Q4_K_M.gguf --host 127.0.0.1 --port 8090 -np 8 -c 65536 -ngl 999 --reasoning off
```

If the model has multiple parts, download all of them into `models/`, and give only the first one after `-m`; llama-server finds the others by itself.

Note: although reasoning is turned off here, Tonglands still asks the model to reason in certain situations, such as when a Tongling is attacked or starving.

<details>
<summary><strong>Open-weight models</strong></summary>

| Model | Weights | Used for each word | Q4_K_M | Q4_K_XL |
|---|---|---|---|---|
| [Qwen3.5 2B](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF) | 1.9B | all | [1.3 GB](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf) | [1.3 GB](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-UD-Q4_K_XL.gguf) |
| [Qwen3.5 4B](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF) | 4.2B | all | [2.7 GB](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-Q4_K_M.gguf) | [2.9 GB](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-UD-Q4_K_XL.gguf) |
| [Gemma 4 E4B](https://huggingface.co/unsloth/gemma-4-E4B-it-GGUF) | 7.5B | about 4B | [5.0 GB](https://huggingface.co/unsloth/gemma-4-E4B-it-GGUF/resolve/main/gemma-4-E4B-it-Q4_K_M.gguf) | [5.1 GB](https://huggingface.co/unsloth/gemma-4-E4B-it-GGUF/resolve/main/gemma-4-E4B-it-UD-Q4_K_XL.gguf) |
| [Qwen3.5 9B](https://huggingface.co/unsloth/Qwen3.5-9B-GGUF) | 9.0B | all | [5.7 GB](https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/resolve/main/Qwen3.5-9B-Q4_K_M.gguf) | [6.0 GB](https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/resolve/main/Qwen3.5-9B-UD-Q4_K_XL.gguf) |
| [Gemma 4 12B](https://huggingface.co/unsloth/gemma-4-12b-it-GGUF) | 11.9B | all | [7.1 GB](https://huggingface.co/unsloth/gemma-4-12b-it-GGUF/resolve/main/gemma-4-12b-it-Q4_K_M.gguf) | [7.4 GB](https://huggingface.co/unsloth/gemma-4-12b-it-GGUF/resolve/main/gemma-4-12b-it-UD-Q4_K_XL.gguf) |
| [Gemma 4 26B-A4B](https://huggingface.co/unsloth/gemma-4-26B-A4B-it-GGUF) | 25.2B | about 4B | [16.9 GB](https://huggingface.co/unsloth/gemma-4-26B-A4B-it-GGUF/resolve/main/gemma-4-26B-A4B-it-UD-Q4_K_M.gguf) | [17.0 GB](https://huggingface.co/unsloth/gemma-4-26B-A4B-it-GGUF/resolve/main/gemma-4-26B-A4B-it-UD-Q4_K_XL.gguf) |
| [Qwen3.8 27B](https://huggingface.co/unsloth/Qwen3.8-27B-GGUF) | 27.3B | all | [16.6 GB](https://huggingface.co/unsloth/Qwen3.8-27B-GGUF/resolve/main/Qwen3.8-27B-UD-Q4_K_M.gguf) | [17.7 GB](https://huggingface.co/unsloth/Qwen3.8-27B-GGUF/resolve/main/Qwen3.8-27B-UD-Q4_K_XL.gguf) |
| [Gemma 4 31B](https://huggingface.co/unsloth/gemma-4-31B-it-GGUF) | 30.7B | all | [18.3 GB](https://huggingface.co/unsloth/gemma-4-31B-it-GGUF/resolve/main/gemma-4-31B-it-Q4_K_M.gguf) | [18.8 GB](https://huggingface.co/unsloth/gemma-4-31B-it-GGUF/resolve/main/gemma-4-31B-it-UD-Q4_K_XL.gguf) |
| [Nemotron 3.5 Lightning 30B-A3B](https://huggingface.co/unsloth/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-GGUF) | 32.9B | about 3B | [25.3 GB](https://huggingface.co/unsloth/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-GGUF/resolve/main/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-UD-Q4_K_M.gguf) | [25.5 GB](https://huggingface.co/unsloth/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-GGUF/resolve/main/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-UD-Q4_K_XL.gguf) |
| [Qwen3.6 35B-A3B](https://huggingface.co/unsloth/Qwen3.6-35B-A3B-GGUF) | 34.7B | about 3B | [22.1 GB](https://huggingface.co/unsloth/Qwen3.6-35B-A3B-GGUF/resolve/main/Qwen3.6-35B-A3B-UD-Q4_K_M.gguf) | [22.4 GB](https://huggingface.co/unsloth/Qwen3.6-35B-A3B-GGUF/resolve/main/Qwen3.6-35B-A3B-UD-Q4_K_XL.gguf) |
| [Qwen4 35B-A3B](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF) | 56.4B in the file | about 3B | 35.2 GB: [part 1](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-Q4_K_M/Qwen4-35B-A3B-UD-Q4_K_M-00001-of-00002.gguf), [part 2](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-Q4_K_M/Qwen4-35B-A3B-UD-Q4_K_M-00002-of-00002.gguf) | 36.6 GB: [part 1](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf), [part 2](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00002-of-00002.gguf) |
| [Nemotron 3.5 Bolt 74B-A9B](https://huggingface.co/unsloth/NVIDIA-Nemotron-3.5-Bolt-74B-A9B-GGUF) | 74.0B | about 9B | – | 50.2 GB: [part 1](https://huggingface.co/unsloth/NVIDIA-Nemotron-3.5-Bolt-74B-A9B-GGUF/resolve/main/UD-Q4_K_XL/NVIDIA-Nemotron-3.5-Bolt-74B-A9B-UD-Q4_K_XL-00001-of-00003.gguf), [part 2](https://huggingface.co/unsloth/NVIDIA-Nemotron-3.5-Bolt-74B-A9B-GGUF/resolve/main/UD-Q4_K_XL/NVIDIA-Nemotron-3.5-Bolt-74B-A9B-UD-Q4_K_XL-00002-of-00003.gguf), [part 3](https://huggingface.co/unsloth/NVIDIA-Nemotron-3.5-Bolt-74B-A9B-GGUF/resolve/main/UD-Q4_K_XL/NVIDIA-Nemotron-3.5-Bolt-74B-A9B-UD-Q4_K_XL-00003-of-00003.gguf) |
| [NemoChonk Nano 95B-A7B (preview)](https://huggingface.co/unsloth/NemoChonk-Nano-95B-A7B-Preview-GGUF) | 95.2B | about 7B | – | 53.4 GB: [part 1](https://huggingface.co/unsloth/NemoChonk-Nano-95B-A7B-Preview-GGUF/resolve/main/UD-Q4_K_XL/NemoChonk-Nano-95B-A7B-Preview-UD-Q4_K_XL-00001-of-00002.gguf), [part 2](https://huggingface.co/unsloth/NemoChonk-Nano-95B-A7B-Preview-GGUF/resolve/main/UD-Q4_K_XL/NemoChonk-Nano-95B-A7B-Preview-UD-Q4_K_XL-00002-of-00002.gguf) |

</details>

## Connect to OpenAI or Anthropic

For paid models, Claude Haiku 5.5 and GPT-6 Luna are set up, currently the cheapest options (as of January 2027). Get a key from [Anthropic](https://platform.claude.com/settings/keys) or [OpenAI](https://platform.openai.com/api-keys). Enter it in Tonglands under **Settings**, **Connect**, where you can also read what happens with it.

With Docker and without, you can put the keys into a file called `.env` in the project's folder instead. Then they are there every time you start Tonglands:

```
ANTHROPIC_API_KEY=...
OPENAI_API_KEY=...
```

**Estimated costs:** in one of our worlds, six Tonglings with GPT-6 Luna had 1,719 thoughts in almost ten days of their time, for $0.67 in all. The **Status** panel shows what yours has cost so far.


# Difficulty

Smaller models, with less than about 10B parameters, find it harder to keep the Tonglings alive. For them, lower the difficulty under **Settings**, **Tuning**. Haiku 5.5 and GPT-6 Luna plan further ahead, so you can raise it. This changes, among other things, how much energy thinking costs, how much food grows, how cold the winters are and how dangerous the Snarls are. You can move the slider at any time.


---

Tested on macOS with local models (Qwen3.5 2B Q4_K_M, Qwen3.5 9B Q4_K_M, Gemma 4 26B-A4B Q4_K_M and Qwen4 35B-A3B Q4_K_XL) and paid models (Haiku 5.5 and GPT-6 Luna).
