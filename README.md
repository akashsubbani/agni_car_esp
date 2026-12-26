# Talking car (ESP32 DevKit V1, L298N, BO motors)

A small car you drive by talking to an Android tablet. The tablet listens through its microphone, sends moves to the car over Bluetooth, and answers the questions you taught it through its speaker.

Everything is free. There is no AI service and no API key. The tablet needs internet for speech recognition, which Chrome does online.

## 1. Teach it your questions

`questions.txt` already holds 56 questions: the car and its parts, design thinking, robotics, manufacturing, technology, STEM, makerspaces, a few for fun, and the time and date. Change or add any you like. The format is:

```
Q: Who made you?
Q: Who built you?
A: My team built me.
```

- People don't have to use your exact words. Add extra `Q:` lines for ways of asking that sound very different.
- Several `A:` lines under one question are used in turn.
- `{name}`, `{time}` and `{date}` are filled in for you.
- A `K:` line lists names, such as `K: motor driver, L298N`. If a question matches nothing else but contains one of the names, that answer is used.
- The `NAME:` line sets the car's name everywhere, and people say it to get the car's attention. The names after the first comma are other things it answers to.
- The `UNKNOWN:` line is what the car says when it doesn't know.

You can also add questions in the app with **Add a question**. They work at once and are kept on that tablet only, so clearing Chrome's data removes them. If one matches a built-in question, your answer is used. **Save a file** gives you a `questions.txt` with everything in it: put it in place of the one here to make them permanent.

## 2. Put it on Vercel

1. Create a GitHub repository and upload everything in this folder.
2. On vercel.com choose **Add New > Project**, import the repository, leave **Framework Preset** as **Other** and click **Deploy**. There are no settings or keys to add.
3. To change the questions later, edit `questions.txt` on GitHub. Vercel updates the site by itself; then reload the page on the tablet.

## 3. Wire the car

See `docs/wiring_diagram.png`.

| ESP32 pin | Goes to |
| --- | --- |
| GPIO 25 | L298N ENA (left speed) |
| GPIO 26, GPIO 27 | L298N IN1, IN2 (left motor) |
| GPIO 14, GPIO 33 | L298N IN3, IN4 (right motor) |
| GPIO 32 | L298N ENB (right speed) |
| GPIO 5 | HC-SR04 TRIG (optional) |
| GPIO 18 | HC-SR04 ECHO, through the 1k and 2k resistors (optional) |
| GPIO 23 | Active buzzer + (optional) |
| GPIO 4 | Headlight LEDs (optional), each with its own 220 ohm resistor to GND |
| GPIO 21 | OLED SDA |
| GPIO 22 | OLED SCL (also printed SCK) |
| 3V3 | OLED VCC |
| VIN | L298N 5V screw (this is an output of the L298N) |
| GND | Ground of every board, and battery - |

The left motor goes to OUT1 and OUT2, the right motor to OUT3 and OUT4. With four motors, join the two left ones together and the two right ones together.

L298N jumpers: take off the two small ones on ENA and ENB, or the speed can't be changed. Leave on the one behind the screw terminals (5V enable), because it makes the 5 V for the ESP32.

Power:

- Use two rechargeable 3.7 V Li-ion cells of the same type and charge. Put them in the case the right way round.
- The case must join the cells **in series**. Before connecting it, measure its two wires with a multimeter: about 7.4 V, up to 8.4 V when full. If it shows about 3.7 to 4.2 V, it is a parallel case and won't work here.
- Battery + goes through the switch to the L298N **12V** screw. Battery - goes to the L298N GND screw. Never connect the battery to VIN, 5V or 3V3: 7.4 V on 3V3 or on the 5V line can destroy the ESP32 or the sensor.
- No booster is needed.
- Before the first run, check that the L298N 5V screw reads about 5 V with the ESP32 not yet connected.
- Recharge when the two cells together read about 7 V. Below that the 5 V supply sags and the ESP32 may restart. Going under 6 V damages the cells. Cells with built-in protection are safer.
- Take the cells out and charge them in a proper Li-ion charger with a slot for each cell. Don't charge the pair in the case with a single-cell TP4056 board.
- Switch the car off before plugging USB into the ESP32.

OLED: this needs the I2C kind, with 4 pins (GND, VCC, SCL, SDA). The 7-pin SPI kind won't work with this wiring. Check the order printed on your board, because some swap VCC and GND.

Motors: ordinary yellow BO motors are 3 to 6 V. The L298N uses up about 2 V, and the sketch limits the power so they get about 6 V at most.

## 4. Load the firmware

1. In Arduino IDE 2, add `https://espressif.github.io/arduino-esp32/package_esp32_index.json` under **File > Preferences > Additional boards manager URLs**, then install **esp32 by Espressif Systems**. In **Tools > Manage Libraries** install **U8g2** by oliver.
2. Open `firmware/AI_Voice_Car_ESP32/AI_Voice_Car_ESP32.ino`.
3. Set **Board** to **DOIT ESP32 DEVKIT V1** (or **ESP32 Dev Module**) and pick the port. Upload. If it stops at "Connecting...", hold the BOOT button until the upload starts. If no port appears, install the driver for the USB chip on your board (CP2102 or CH340).
4. At the top of the sketch, set `MOTOR_RATED_VOLTS` to your motors' voltage. If a motor runs backwards, change `LEFT_INVERT` or `RIGHT_INVERT`. If the motors only hum at low speed, raise `MIN_PWM`.
5. If the picture on the OLED is shifted sideways or has a strip of snow at one edge, change `OLED_SH1106` to `OLED_SSD1306` in the `#define OLED` line.

## 5. Drive

1. Open your Vercel address in **Chrome** on the tablet, switch the car on, tap **Connect car** and pick **AI-Car-ESP32**. Don't pair it in Android's Bluetooth settings.
2. Tap the face and speak. Allow the microphone the first time. Turn on **Hands-free** to keep it listening.
3. In **Settings**, press **Drive 2 seconds**, measure how far it went and type that in. Do the same with the quarter turn. Distances and angles are timed, so they are approximate and drift as the battery drains.

The car on the screen moves only when the real car reports that it is moving. With no car connected its flame is nearly out, and it answers no questions and takes no commands: it only asks you to connect Bluetooth. **Connect car** lights it again.

When Agni answers a question about a part or a topic, a small moving drawing of it appears beside the car (`js/scenes.js`).

The screen has a light theme; turn on **Dark theme** in **Settings** for the dark one.

Choose how it sounds with **Voice** on the main screen. **Tune voice** has the tablet's installed voices, pitch and speed.

| Say | The car |
| --- | --- |
| "go forward" | drives for 2 seconds (change this in Settings) |
| "go forward 50 cm", "go back for 3 seconds" | drives that far or that long |
| "keep going forward" | drives until you say "stop" |
| "turn left", "turn right 45 degrees" | turns; 90 degrees if you give no angle |
| "go forward then turn left" | does both in order |
| "faster", "speed 50", "dance", "honk" | does that; the horn sounds from the tablet, so turn its media volume up |
| "lights on" | makes the whole OLED glow, and lights the headlight LEDs if fitted |
| "stop" | stops at once |
| "aage chalo", "peeche jao", "baaye mudo", "ruko" | the same in Hindi |

Left and right are the car's own left and right. In hands-free mode, say its name before a question ("Agni, who made you?", using the name in `questions.txt`), so it ignores people talking nearby. The car also stops by itself if the tablet disconnects, or at an obstacle if the distance sensor is fitted.

## Tests

`npm test` checks the driving commands, the question matching and your `questions.txt`. Nothing needs installing.
