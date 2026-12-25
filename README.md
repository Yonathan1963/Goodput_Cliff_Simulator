# Goodput Cliff Simulator

How much of the work of an LLM server actually reaches its users in time? Change the load, the batch limit, the prompt length or the latency targets of one serving replica, and watch throughput, goodput and the cost per good result. Then find the cliff.

It accompanies Part 20, "Performance and Application Design," of the article series **Learning by Doing: AI Data Centers & AI Networking Infrastructure**.

<!-- Add the link to the article or the series here, for example your LinkedIn article URL. -->

**Live:** https://yonathan1963.github.io/Goodput_Cliff_Simulator/

![The study check: the proposal wins every number on the slide and delivers fewer good results at a higher price.](docs/screenshot-study-check.png)

## What you can change

| Knob | What it does |
| --- | --- |
| Offered load | Requests per second for one replica. You can also click or drag in the chart. |
| Batch limit | How many requests the engine works on at the same time |
| Queue limit | How many requests may wait before the replica refuses new ones |
| Average prompt and answer, request lengths | The workload, with a realistic long tail or with identical requests |
| Targets | Time to first token and time per output token |
| Answers that pass the quality check | A percentage, with shortcuts for 16 bits, FP8 and INT4. The values are illustrative, and the format changes only the quality here, not the speed. |
| Price and engine | Price per hour, prefix cache, the three times of the engine model, and other random arrivals |

## What you see

- **The chart** shows completed requests and requests in time over the offered load. Green background: at least 98 percent in time. **Keep as A to compare** holds the current curve as a dashed line while you change something.
- **Inside the replica** plays 30 minutes in 30 seconds: who waits outside, how full the batch is, and how long a token takes.
- **The slide and the user** puts the numbers of a typical change request next to the numbers the users notice.
- **The service: how many replicas?** repeats the capacity table of the article for your own load, peak and failure domain.

## Seven experiments

Each one asks for your prediction first. Links open them directly, with `#de/...` for German.

| Experiment | Link | In the article |
| --- | --- | --- |
| The cliff | `#en/cliff` | Table 5 |
| A larger batch | `#en/batch` | Table 6 |
| Say no early | `#en/queue` | "The Cliff" |
| Shorter answers | `#en/answers` | "Bound Context and Generation" |
| Longer prompts | `#en/prompts` | Appendix D |
| A different promise | `#en/promise` | Appendix D |
| The study check | `#en/study` | Table 14 |

Your own settings are part of the address, for example `#en/lab/load=12,batch=256`. The replica table is at `#en/replicas`.

## The model

One replica with continuous batching and open random arrivals, simulated for 30 minutes per point. Every step gives one token to each request in the batch and takes 12 ms, plus 0.15 ms per request in the batch, plus 0.02 ms per prompt token if a new prompt joins. It's the model of `goodput.py` in Appendix D of the article, with the same random numbers, so the default settings give the numbers of Tables 5, 6, 7 and 14. The queue limit and the prefix cache are additions.

Check it with Node.js:

```
node tests/check-article-numbers.js
```

**What it leaves out:** memory limits, chunked prefill, speculative decoding, and users who give up and retry. All prices, times and quality values are illustrative. It explains behavior, it doesn't predict the capacity of your hardware. For that, measure your own engine, for example with `vllm bench serve --goodput`.

## Other public simulators

- [Capacity Lab](https://jains99.github.io/llm-capacity-lab/): does a model fit on a GPU, with memory, KV cache, latency and topology, in the browser
- [LLM Serving Playground](https://liyingliu.github.io/llm-serving-playground/): scheduling and KV cache step by step, in the browser
- [Vidur](https://github.com/microsoft/vidur) by Microsoft Research and [Inference Lab](https://github.com/doublewordai/inference-lab): detailed simulators for the command line

## Run it locally

No dependencies, no build step, no network access. Download the repository with **Code > Download ZIP** and open `index.html` in a current browser (Chrome, Edge, Firefox or Safari from 2024 on).

## Files

| File | Content |
| --- | --- |
| `index.html`, `css/style.css` | Page and styles, light and dark mode |
| `js/engine.js` | The serving model, also usable in Node.js |
| `js/text.js` | All texts in English and German, and the settings of the experiments |
| `js/app.js` | Controls, charts and playback |
| `tests/check-article-numbers.js` | Compares the simulator with the numbers in the article |

## License

MIT, see [LICENSE](LICENSE).
