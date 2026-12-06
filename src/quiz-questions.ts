import type { QuizQuestion } from "./quiz";

export const openingQuizQuestionId: string = "irreconcilable-weather-conditions";

/** Original quiz prompts with a factual source for each reveal. */
export const quizQuestions: readonly QuizQuestion[] = [
  {
    "id": "infrastructure-takeaway-edition",
    "title": "Infrastructure, takeaway edition",
    "setup": "In 2022, a gang in Bihar posed as government officials and completed an infrastructure operation with suspicious efficiency. What did they take away?",
    "choices": [
      "A mobile tower, for better work from home",
      "A 60-foot steel bridge",
      "The CCTV cameras, including their farewell footage",
      "A foundation stone—the project’s most completed component"
    ],
    "answer": 1,
    "explanation": "The thieves dismantled an unused bridge in Rohtas district using machinery and cutting equipment. Residents initially believed they were authorised workers.",
    "source": {
      "title": "BBC reporting · MyJoyOnline",
      "url": "https://www.myjoyonline.com/8-arrested-for-stealing-a-60-foot-long-bridge-in-india/"
    }
  },
  {
    "id": "irreconcilable-weather-conditions",
    "title": "Two frogs got divorced.",
    "setup": "In 2019, a group in Bhopal arranged a symbolic divorce for two frogs. What relationship problem required this intervention?",
    "choices": [
      "The groom was still active on Shaadi.com",
      "Their families disagreed over the number of flies at the reception",
      "One wanted children; the other wanted a separate ecosystem",
      "It wouldn’t stop raining"
    ],
    "answer": 3,
    "explanation": "The frogs had previously been ceremonially married to encourage rainfall. After heavy rain, organisers performed a symbolic separation using clay frogs, hoping to stop it.",
    "source": {
      "title": "The New Indian Express",
      "url": "https://www.newindianexpress.com/nation/2019/sep/12/two-months-after-wedlock-to-bring-rain-frog-couple-divorced-in-bhopal-to-end-downpour-2032645.html"
    }
  },
  {
    "id": "identity-crisis-unlimited-refills",
    "title": "Identity crisis, unlimited refills",
    "setup": "In 2021, Taiwanese diners demonstrated a level of commitment usually reserved for marriage: changing their legal names for a restaurant offer. What did they add to their names?",
    "choices": [
      "Salmon",
      "Tuna",
      "Food Blogger",
      "The Owner’s Nephew"
    ],
    "answer": 0,
    "explanation": "Sushi chain Sushiro offered free meals to customers whose identification contained the Chinese characters for “salmon.” People registered new names to qualify, including one meaning “Salmon Rice Bowl.”",
    "source": {
      "title": "Taipei Times",
      "url": "https://www.taipeitimes.com/News/taiwan/archives/2021/03/18/2003754047"
    }
  },
  {
    "id": "some-assembly-imagined",
    "title": "Some assembly imagined",
    "setup": "In 2021, an Italian artist sold a sculpture for roughly €15,000. What made bubble wrap an unnecessary expense?",
    "choices": [
      "The sculpture was made of bubble wrap",
      "It existed only as an Instagram filter",
      "It had no physical form",
      "The buyer had to carve it themselves, using an IKEA Allen key"
    ],
    "answer": 2,
    "explanation": "Salvatore Garau’s *Io sono* was an “immaterial” sculpture: a conceptual artwork without a physical object. The sale took place at an auction in Milan.",
    "source": {
      "title": "Le Monde",
      "url": "https://www.lemonde.fr/m-le-mag/article/2021/06/11/en-italie-une-sculpture-invisible-vendue-aux-encheres-pres-de-15-000-euros_6083767_4500055.html"
    }
  },
  {
    "id": "the-committee-s-natural-predator",
    "title": "The committee’s natural predator",
    "setup": "In a story reported in 2025, a Czech wetland restoration project received unexpected help from workers who submitted neither an invoice nor a presentation. Who did the work?",
    "choices": [
      "Retired engineers who had escaped the project’s WhatsApp group",
      "An intern who confused “proposed” with “please proceed”",
      "A committee that accidentally implemented its own recommendation",
      "Beavers"
    ],
    "answer": 3,
    "explanation": "Beavers built dams in the Brdy Protected Landscape Area that achieved work conservationists had planned. Czech conservation officials estimated savings of about 30 million crowns.",
    "source": {
      "title": "National Geographic",
      "url": "https://www.nationalgeographic.com/animals/article/beaver-dam-czech-republic"
    }
  },
  {
    "id": "intelligence-subject-to-availability",
    "title": "Intelligence, subject to availability",
    "setup": "During the Cold War, the CIA tried turning an animal into a mobile listening device. Which recruit did it apparently expect to follow instructions?",
    "choices": [
      "A dog with diplomatic immunity",
      "A cat fitted with a microphone and transmitter",
      "A pigeon with LinkedIn Premium",
      "An uncle who stands on the balcony “just observing”"
    ],
    "answer": 1,
    "explanation": "Beginning in 1964, the CIA tested a cat carrying listening equipment. The agency says controlling its movements proved impractical, and the programme ended in 1967 without operational deployment.",
    "source": {
      "title": "CIA",
      "url": "https://www.cia.gov/stories/story/natural-spies-animals-in-espionage/"
    }
  },
  {
    "id": "please-action-the-attached-population-crisis",
    "title": "Please action the attached population crisis",
    "setup": "In 2010, South Korea’s health ministry announced a monthly office blackout at 7 p.m. What did it hope employees would do?",
    "choices": [
      "Go home, spend time with their partners and have more children",
      "Admit that the meeting had only continued because everyone could still see the slides",
      "Discover which colleague had been charging an electric scooter under their desk",
      "Finally experience unpaid overtime without the harsh lighting"
    ],
    "answer": 0,
    "explanation": "The blackout supported a monthly “Family Day,” encouraging staff to leave work and spend time with family. Raising the country’s low birthrate was an explicit aim.",
    "source": {
      "title": "The Korea Times",
      "url": "https://www.koreatimes.co.kr/southkorea/20100119/ministry-plans-blackout-for-procreation"
    }
  },
  {
    "id": "interplanetary-property-dispute",
    "title": "Interplanetary property dispute",
    "setup": "NASA sent its Pathfinder mission to Mars in 1997. Three men in Yemen reportedly wanted the agency to stop its activities there. What was their complaint?",
    "choices": [
      "The rover was parked in a residents-only space",
      "NASA hadn’t paid the society maintenance charges",
      "Mars was their ancestral property",
      "They had already booked the location for a destination wedding"
    ],
    "answer": 2,
    "explanation": "Contemporary reporting described a lawsuit claiming that their ancestors had left them Mars around 3,000 years earlier. They sought to halt NASA’s research; the report did not establish that their ownership claim was valid.",
    "source": {
      "title": "WIRED",
      "url": "https://www.wired.com/1997/07/mars-land-claim/"
    }
  },
  {
    "id": "finally-transferable-skills",
    "title": "Finally, transferable skills",
    "setup": "Tokyo resident Shoji Morimoto built a business around something that would make an Indian parent ask, “Iske bhi paise milte hain?” What do customers hire him for?",
    "choices": [
      "Writing resignation letters in haiku",
      "Being present and doing almost nothing",
      "Pretending to be their boss when the landlord calls",
      "Explaining to their relatives that “content” is a job"
    ],
    "answer": 1,
    "explanation": "Morimoto offers companionship with very limited demands: accompanying someone or simply being there. Reuters reported in 2022 that he had completed thousands of bookings.",
    "source": {
      "title": "Reuters reporting · Onmanorama",
      "url": "https://www.onmanorama.com/career-and-campus/top-news/2022/09/06/japanese-man-earns-living-doing-nothing.html"
    }
  },
  {
    "id": "your-notice-period-survives-you",
    "title": "Your notice period survives you",
    "setup": "Rice University engineers took “you can rest when you’re dead” as a design challenge. In 2022, what did they turn into a robotic gripper?",
    "choices": [
      "A lobster shell",
      "A chicken’s foot",
      "An intern who had already received leave approval",
      "A dead spider"
    ],
    "answer": 3,
    "explanation": "Researchers used small puffs of air to extend a dead spider’s legs; releasing the pressure let them curl inward and grip objects. They called the approach “necrobotics.”",
    "source": {
      "title": "Rice University",
      "url": "https://news.rice.edu/news/2022/rice-engineers-get-grip-necrobotic-spiders"
    }
  },
  {
    "id": "find-my-phone-government-edition",
    "title": "Find My Phone: Government Edition",
    "setup": "In 2023, a Chhattisgarh official dropped his phone into water near a dam. His recovery plan escalated considerably beyond “check the pockets again.” What did he arrange?",
    "choices": [
      "A fishing licence in the phone’s name",
      "A drone carrying a very large magnet",
      "Pumping out roughly two million litres of water",
      "Putting the entire reservoir in rice"
    ],
    "answer": 2,
    "explanation": "Water was pumped out to recover food inspector Rajesh Vishwas’s phone, which he had dropped while taking a selfie. He was subsequently suspended.",
    "source": {
      "title": "The Indian Express",
      "url": "https://indianexpress.com/article/india/food-inspector-drains-out-water-from-chhattisgarh-reservoir-8630724/"
    }
  },
  {
    "id": "unacceptable-punctuality",
    "title": "Unacceptable punctuality",
    "setup": "In 2017, a Japanese railway company issued an apology despite receiving no customer complaints. What scandal had shaken the organisation?",
    "choices": [
      "A train departed 20 seconds early",
      "The driver wished passengers “Happy Monday” and meant it",
      "The announcement said “revert back” twice",
      "The tea was served at a temperature suggesting personal hostility"
    ],
    "answer": 0,
    "explanation": "A Tsukuba Express train left a station ahead of its scheduled departure time. The operator apologised and instructed staff to prevent a repeat.",
    "source": {
      "title": "ABC News",
      "url": "https://www.abc.net.au/news/2017-11-17/japan-train-apology-for-leaving-20-seconds-early/9161456"
    }
  },
  {
    "id": "a-joint-investigation",
    "title": "A joint investigation",
    "setup": "In 2022, a court wanted seized cannabis produced as evidence. A report from Mathura police offered an explanation for its disappearance. Who did it blame?",
    "choices": [
      "A retired sniffer dog exploring new interests",
      "An undercover officer who had gone too undercover",
      "A herbal-wellness startup conducting aggressive market research",
      "Rats"
    ],
    "answer": 3,
    "explanation": "The report claimed rats had eaten more than 500 kilograms of cannabis stored at police stations. That was the explanation submitted to court, rather than an independently established account of what happened.",
    "source": {
      "title": "The Times of India",
      "url": "https://timesofindia.indiatimes.com/city/agra/uttar-pradesh-rats-ate-500kg-marijuana-mathura-cops-tell-court/articleshow/95725199.cms"
    }
  },
  {
    "id": "i-agree-to-absolutely-anything",
    "title": "I agree to absolutely anything",
    "setup": "In 2010, retailer Gamestation tested how carefully shoppers read its terms and conditions. What did a prank clause ask for the option to claim?",
    "choices": [
      "Their firstborn’s PlayStation",
      "Their immortal souls",
      "Their family WhatsApp group’s admin rights",
      "Permission to send promotional emails after death"
    ],
    "answer": 1,
    "explanation": "It was an April Fools’ stunt. Customers could opt out of the soul clause; those who noticed received a £5 voucher. The campaign’s copywriter describes sending follow-up emails “returning” everyone else’s souls.",
    "source": {
      "title": "Campaign creator’s account",
      "url": "https://www.onthemark.cc/portfolios/your-soul-is-ours/"
    }
  },
  {
    "id": "promotion-without-a-performance-review",
    "title": "Promotion without a performance review",
    "setup": "In 2023, Norway’s King’s Guard promoted Sir Nils Olav III to major general. What makes his military career unusual?",
    "choices": [
      "He is a reindeer trained for Arctic operations",
      "He is a seagull that seized control of the canteen",
      "He is a king penguin",
      "He is three puffins inside a ceremonial coat"
    ],
    "answer": 2,
    "explanation": "Sir Nils Olav III is the regiment’s mascot and lives at Edinburgh Zoo. His promotion was ceremonial, making a penguin the honorary holder of a very senior military rank.",
    "source": {
      "title": "Guinness World Records",
      "url": "https://www.guinnessworldrecords.com/world-records/103607-highest-ranking-penguin"
    }
  },
  {
    "id": "please-check-dimensions-before-ordering",
    "title": "Please check dimensions before ordering",
    "setup": "In 2014, France discovered a compatibility problem with its new regional trains. Which essential accessory didn’t quite fit?",
    "choices": [
      "Some existing station platforms—the trains were too wide to clear them",
      "The tunnels—the trains were too tall",
      "The ignition—the driver needed an OTP sent to the previous driver",
      "The seats—each passenger needed to bring an Allen key"
    ],
    "answer": 0,
    "explanation": "The wider trains required alterations to numerous older platforms. Their clearance requirements had not been properly accounted for across the existing network.",
    "source": {
      "title": "NPR reporting · KTOO",
      "url": "https://www.ktoo.org/2014/05/23/beaucoup-frances-new-trains-wider-platforms/"
    }
  },
  {
    "id": "the-campaign-nobody-asked-to-smell",
    "title": "The campaign nobody asked to smell",
    "setup": "Burger King’s 2020 advertising showed a Whopper covered in mould. What were customers supposed to find reassuring?",
    "choices": [
      "The security cameras in the kitchen were working",
      "The chef had successfully negotiated work from home",
      "The burger could now grow its own salad",
      "The removal of artificial preservatives"
    ],
    "answer": 3,
    "explanation": "The “Moldy Whopper” campaign showed the burger deteriorating over time to advertise recipes without artificial preservatives. The unappetising appearance was the intended selling point.",
    "source": {
      "title": "Campaign creators · WPP",
      "url": "https://www.wpp.com/en/case-studies/david---burger-king-moldy-whopper"
    }
  },
  {
    "id": "national-customer-care",
    "title": "National customer care",
    "setup": "In 2016, Sweden’s tourist association launched a phone number for the entire country. What happened when someone called?",
    "choices": [
      "An IKEA employee helped identify the missing screw in their life",
      "They were connected to a randomly selected Swedish volunteer",
      "ABBA put them on hold indefinitely",
      "A recording asked whether they were calling from a happier country"
    ],
    "answer": 1,
    "explanation": "“The Swedish Number” connected overseas callers with participating residents for unscripted conversations. The campaign ran for 79 days and is now closed.",
    "source": {
      "title": "Official campaign website",
      "url": "https://www.theswedishnumber.com/"
    }
  },
  {
    "id": "an-emergency-bucket",
    "title": "An emergency bucket",
    "setup": "Greater Manchester Police released a recording of a real emergency call from 2018. What situation had persuaded the caller that police intervention was necessary?",
    "choices": [
      "His local KFC was closed",
      "His friend had returned a different family’s Tupperware",
      "Netflix had asked “Are you still watching?” in a judgmental tone",
      "His ex had posted “Best year ever” suspiciously soon after their breakup"
    ],
    "answer": 0,
    "explanation": "During the national KFC closures, the caller complained that he would have to go to Burger King instead. Police published the recording to discourage misuse of emergency lines.",
    "source": {
      "title": "Greater Manchester Police",
      "url": "https://www.youtube.com/watch?v=b6PWa5Viyk8"
    }
  },
  {
    "id": "dinner-needs-charging",
    "title": "Dinner needs charging",
    "setup": "In 2024, Japan’s Kirin began selling an electric spoon. What culinary problem was this surprisingly qualified spoon designed to address?",
    "choices": [
      "Dinner ratings weren’t reaching your mother quickly enough",
      "People were refusing to eat lauki without vibration feedback",
      "“Just one bite” wasn’t generating subscription revenue",
      "Low-sodium food could taste insufficiently salty"
    ],
    "answer": 3,
    "explanation": "The Electric Salt Spoon uses a weak electric current to enhance perceived salty and umami tastes. It was developed to make low-sodium foods more satisfying without adding more salt.",
    "source": {
      "title": "Kirin’s announcement",
      "url": "https://www.kirinholdings.com/en/newsroom/release/2024/0520_01.html"
    }
  }
];

