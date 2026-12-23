window.REVIEW_SAMPLE = {
  "id": "demo-hanchan-1",
  "title": "範例牌譜 · 東一局",
  "date": "2026-12-23T10:00:00.000Z",
  "source": "內建示範",
  "players": [
    "星",
    "嵐",
    "K",
    "Ben"
  ],
  "hands": [
    {
      "label": "東1局",
      "dealer": 0,
      "honba": 0,
      "riichiSticks": 0,
      "doraIndicators": [
        "3p"
      ],
      "initialHands": [
        "1m 1m 2m 3m 4m 5p 6p 7p 2s 3s 4s 7s 8s",
        "2m 3m 4m 5m 6m 7m 3p 4p 5p 6p 7p 8p 9m",
        "1p 1p 4p 4p 8p 8p 1s 1s 9s 9s E E S",
        "2p 2p 3s 3s 5s 5s 6s 6s 8s 8s 9p 9p W"
      ],
      "events": [
        {
          "type": "draw",
          "player": 0,
          "tile": "9m"
        },
        {
          "type": "discard",
          "player": 0,
          "tile": "9m",
          "tsumogiri": true
        },
        {
          "type": "riichi",
          "player": 0
        },
        {
          "type": "draw",
          "player": 1,
          "tile": "1m"
        },
        {
          "type": "discard",
          "player": 1,
          "tile": "1m",
          "tsumogiri": true
        },
        {
          "type": "draw",
          "player": 2,
          "tile": "3p"
        },
        {
          "type": "discard",
          "player": 2,
          "tile": "S"
        },
        {
          "type": "draw",
          "player": 3,
          "tile": "4s"
        },
        {
          "type": "discard",
          "player": 3,
          "tile": "W"
        },
        {
          "type": "draw",
          "player": 0,
          "tile": "6s"
        },
        {
          "type": "win",
          "player": 0,
          "from": null,
          "tile": "6s"
        }
      ],
      "settlement": {
        "type": "win",
        "winner": 0,
        "mode": "tsumo",
        "han": 3,
        "fu": 20,
        "riichiPlayers": [
          0
        ],
        "yaku": [
          "立直",
          "門前清自摸和",
          "平和"
        ]
      }
    },
    {
      "label": "東2局",
      "dealer": 1,
      "honba": 0,
      "riichiSticks": 0,
      "doraIndicators": [
        "3p"
      ],
      "initialHands": [
        "1m 1m 2m 3m 4m 5p 6p 7p 2s 3s 4s 7s 8s",
        "2m 3m 4m 5m 6m 7m 3p 4p 5p 6p 7p 8p 9m",
        "1p 1p 4p 4p 8p 8p 1s 1s 9s 9s E E S",
        "2p 2p 3s 3s 5s 5s 6s 6s 8s 8s 9p 9p W"
      ],
      "events": [
        {
          "type": "draw",
          "player": 1,
          "tile": "1m"
        },
        {
          "type": "discard",
          "player": 1,
          "tile": "1m",
          "tsumogiri": true
        },
        {
          "type": "draw",
          "player": 2,
          "tile": "3p"
        },
        {
          "type": "discard",
          "player": 2,
          "tile": "3p",
          "tsumogiri": true
        },
        {
          "type": "draw",
          "player": 3,
          "tile": "4s"
        },
        {
          "type": "discard",
          "player": 3,
          "tile": "W"
        },
        {
          "type": "draw",
          "player": 0,
          "tile": "4p"
        },
        {
          "type": "discard",
          "player": 0,
          "tile": "4p",
          "tsumogiri": true
        },
        {
          "type": "call",
          "player": 2,
          "call": "pon",
          "from": 0,
          "tiles": [
            "4p",
            "4p"
          ]
        },
        {
          "type": "discard",
          "player": 2,
          "tile": "S"
        },
        {
          "type": "draw",
          "player": 3,
          "tile": "1m"
        },
        {
          "type": "discard",
          "player": 3,
          "tile": "1m",
          "tsumogiri": true
        },
        {
          "type": "draw",
          "player": 0,
          "tile": "6s"
        },
        {
          "type": "win",
          "player": 0,
          "from": null,
          "tile": "6s"
        }
      ],
      "settlement": {
        "type": "win",
        "winner": 0,
        "mode": "tsumo",
        "han": 2,
        "fu": 20,
        "riichiPlayers": [],
        "yaku": [
          "門前清自摸和",
          "平和"
        ]
      }
    }
  ]
};
