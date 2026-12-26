/*
  AI Voice Car - ESP32 DevKit V1 firmware
  ---------------------------------------
  The tablet does the talking part (microphone, answers, speaker) and sends
  short text commands to this board over Bluetooth Low Energy (Nordic UART
  Service). Connect from the web app's Connect button, not from the tablet's
  Bluetooth settings.

  Hardware: ESP32 DevKit V1, L298N motor driver, BO motors (one or two on each
  side), two Li-ion cells in series (7.4 V), optional 1.3 inch I2C OLED (4 pins)
  as the face, HC-SR04 obstacle sensor and active buzzer.

  Arduino IDE: board package "esp32 by Espressif Systems" 3.x or 4.x
    Board:    "DOIT ESP32 DEVKIT V1" or "ESP32 Dev Module"
    Library:  "U8g2" by oliver (Tools > Manage Libraries)

  Commands (one per write, or several joined with ';'), case-insensitive:
    F [ms]   forward          B [ms]   backward
    L [ms]   spin left        R [ms]   spin right
    FL [ms]  forward-left arc FR [ms]  forward-right arc
    S        stop now and clear any queued moves
    V n      speed 0-100 (%)
    H [ms]   horn (buzzer), default 300 ms
    LED 0|1  lights off / on (the screen glows, plus LEDs if fitted)
    OBS 0|1  obstacle stop off / on
    DANCE    a short fun routine
    FACE I|L|T  face: idle, listening, talking (no reply)
    HB       heartbeat from the app (no reply)
    PING     replies PONG
  A move with a time (e.g. "F 1500") is queued and runs for that long.
  A move without a time runs until the next command. If the app has been
  sending HB and goes silent for 2 seconds, such a move is stopped.
  The board replies "OK F 1500", "OBSTACLE 14", "DONE", and, twice a second
  and whenever the movement changes, "STAT <state> <speed%> <distance cm or -1>".
*/

#include <Arduino.h>
#include <Wire.h>
#include <U8g2lib.h>
#include <esp_arduino_version.h>
#if ESP_ARDUINO_VERSION_MAJOR >= 4
  #include <BLE.h>          // new unified BLE API (board package 4.x)
  #define NEW_BLE_API 1
#else
  #include <BLEDevice.h>    // classic BLEDevice API (board package 2.x / 3.x)
  #include <BLEServer.h>
  #include <BLEUtils.h>
  #include <BLE2902.h>
  #define NEW_BLE_API 0
#endif

// ---------------- SET THESE TWO FOR YOUR MOTORS AND BATTERY ----------------
// The L298N uses up about 2 V itself. What is left is capped at the motors' rated voltage.
const float MOTOR_RATED_VOLTS = 6.0;   // yellow BO motors are 3 to 6 V
const float BATTERY_FULL_VOLTS = 8.4;  // two Li-ion cells in series, fully charged
const float DRIVER_DROP_VOLTS = 1.8;   // lost inside the L298N

// ---------------- Screen ----------------
#define OLED_SH1106  1   // most 1.3 inch screens
#define OLED_SSD1306 2   // most 0.96 inch screens
#define OLED OLED_SH1106 // picture shifted sideways or snowy at an edge? Try the other one

// ---------------- Pins (change here if you wire differently) ----------------
const int PIN_SDA = 21;    // OLED SDA
const int PIN_SCL = 22;    // OLED SCL (also SCK)
const int PIN_ENA = 25;    // L298N ENA (left speed; take the jumper off)
const int PIN_IN1 = 26;    // L298N IN1 (left motor)
const int PIN_IN2 = 27;    // L298N IN2 (left motor)
const int PIN_IN3 = 14;    // L298N IN3 (right motor)
const int PIN_IN4 = 33;    // L298N IN4 (right motor)
const int PIN_ENB = 32;    // L298N ENB (right speed; take the jumper off)

const int PIN_TRIG = 5;    // HC-SR04 TRIG
const int PIN_ECHO = 18;   // HC-SR04 ECHO (through a 1k/2k divider: 5V -> 3.3V)
const int PIN_BUZZER = 23; // active buzzer
const int PIN_LIGHTS = 4;  // optional headlight LEDs, each with a 220 ohm resistor
const int PIN_STATUS_LED = 2;   // on-board blue LED: on = tablet connected
const int STATUS_LED_ON = HIGH;

#define LOG(x) Serial.println(x)

// ---------------- Tuning ----------------
const char *BLE_NAME = "AI-Car-ESP32";
const bool LEFT_INVERT = false;   // set true if the left motor runs backwards
const bool RIGHT_INVERT = false;  // set true if the right motor runs backwards
const int MIN_PWM = 100;          // raise this if the motors hum but don't turn
const int PWM_HZ = 1000;          // the L298N and BO motors pull best at a low frequency
const int TURN_PERCENT = 65;      // spin turns run at this % of drive speed
const int ARC_INNER_PERCENT = 35; // inner wheel speed on FL / FR arcs
int stopDistanceCm = 20;          // obstacle stop distance when going forward

// ---------------- BLE UART (Nordic UART Service UUIDs) ----------------
#define NUS_SERVICE "6E400001-B5A3-F393-E0A9-E50E24DCCA9E"
#define NUS_RX      "6E400002-B5A3-F393-E0A9-E50E24DCCA9E"  // tablet writes here
#define NUS_TX      "6E400003-B5A3-F393-E0A9-E50E24DCCA9E"  // board notifies here

#if NEW_BLE_API
BLEServer server;
BLECharacteristic txChar;
#else
BLEServer *server = nullptr;
BLECharacteristic *txChar = nullptr;
#endif
volatile bool tabletConnected = false;
bool wasConnected = false;

// Incoming commands are handed from the BLE task to loop() through a buffer.
portMUX_TYPE rxMux = portMUX_INITIALIZER_UNLOCKED;
char rxBuffer[512];
size_t rxLen = 0;

// ---------------- Motion state ----------------
enum Move : uint8_t { M_STOP, M_FWD, M_BACK, M_LEFT, M_RIGHT, M_FL, M_FR };
const char *MOVE_NAMES[] = {"STOP", "F", "B", "L", "R", "FL", "FR"};

struct Step { Move move; uint32_t ms; };
const int QUEUE_SIZE = 24;
Step queue[QUEUE_SIZE];
int qHead = 0, qCount = 0;

Move current = M_STOP;
uint32_t moveEndsAt = 0;   // 0 = runs until the next command
int speedPercent = 70;
bool obstacleStop = true;
bool lightsOn = false;
uint32_t hornEndsAt = 0;
int lastDistance = -1;
uint32_t lastPing = 0, lastStat = 0;
int closeReadings = 0;             // obstacle must be seen twice in a row
bool heartbeatSeen = false;        // true once the app sends HB
uint32_t lastCommandAt = 0;
const uint32_t HEARTBEAT_TIMEOUT_MS = 2000;

// ---------------- Helpers ----------------
void notify(const String &msg) {
  if (!msg.startsWith("STAT")) LOG("-> " + msg);
  if (!tabletConnected || !txChar) return;
#if NEW_BLE_API
  txChar.setValue((const uint8_t *)msg.c_str(), msg.length());
  txChar.notify();
#else
  txChar->setValue((uint8_t *)msg.c_str(), msg.length());
  txChar->notify();
#endif
}

int maxPwm() {
  float share = MOTOR_RATED_VOLTS / (BATTERY_FULL_VOLTS - DRIVER_DROP_VOLTS);
  return share >= 1.0f ? 255 : (int)(255 * share);
}

int pwmFor(int percent) {
  if (percent <= 0) return 0;
  return map(constrain(percent, 1, 100), 1, 100, min(MIN_PWM, maxPwm()), maxPwm());
}

// speed -100..100 (negative = backwards). IN pins set the direction and EN the
// speed. Both IN pins LOW with EN on = brake, so 0 stops the wheel at once.
void driveMotor(int en, int in1, int in2, int speed, bool invert) {
  if (invert) speed = -speed;
  digitalWrite(in1, speed > 0 ? HIGH : LOW);
  digitalWrite(in2, speed < 0 ? HIGH : LOW);
  analogWrite(en, speed == 0 ? 255 : pwmFor(abs(speed)));
}

void setMotors(int left, int right) {
  driveMotor(PIN_ENA, PIN_IN1, PIN_IN2, left, LEFT_INVERT);
  driveMotor(PIN_ENB, PIN_IN3, PIN_IN4, right, RIGHT_INVERT);
}

void applyMove(Move m) {
  int s = speedPercent;
  int t = s * TURN_PERCENT / 100;
  int inner = s * ARC_INNER_PERCENT / 100;
  switch (m) {
    case M_FWD:   setMotors(s, s); break;
    case M_BACK:  setMotors(-s, -s); break;
    case M_LEFT:  setMotors(-t, t); break;
    case M_RIGHT: setMotors(t, -t); break;
    case M_FL:    setMotors(inner, s); break;
    case M_FR:    setMotors(s, inner); break;
    default:      setMotors(0, 0); break;
  }
  current = m;
}

bool goingForward() { return current == M_FWD || current == M_FL || current == M_FR; }

void clearQueue() { qHead = 0; qCount = 0; }

void stopAll() {
  clearQueue();
  applyMove(M_STOP);
  moveEndsAt = 0;
}

void startStep(const Step &st) {
  applyMove(st.move);
  moveEndsAt = st.ms ? millis() + st.ms : 0;
  if (moveEndsAt == 0 && st.ms) moveEndsAt = 1;  // millis() wrap guard
}

void enqueue(Move m, uint32_t ms) {
  if (qCount >= QUEUE_SIZE) { notify("ERR QUEUE FULL"); return; }
  queue[(qHead + qCount) % QUEUE_SIZE] = {m, ms};
  qCount++;
}

bool popStep(Step &out) {
  if (qCount == 0) return false;
  out = queue[qHead];
  qHead = (qHead + 1) % QUEUE_SIZE;
  qCount--;
  return true;
}

void horn(uint32_t ms) {
  digitalWrite(PIN_BUZZER, HIGH);
  hornEndsAt = millis() + ms;
}

// Returns distance in cm, or -1 if no echo (sensor missing or nothing in range).
int readDistanceCm() {
  digitalWrite(PIN_TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(PIN_TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(PIN_TRIG, LOW);
  unsigned long us = pulseIn(PIN_ECHO, HIGH, 25000UL);  // ~4 m max
  if (us == 0) return -1;
  return (int)(us / 58UL);
}

// ---------------- Face on the OLED ----------------
#if OLED == OLED_SSD1306
U8G2_SSD1306_128X64_NONAME_F_HW_I2C oled(U8G2_R0, U8X8_PIN_NONE, PIN_SCL, PIN_SDA);
#else
U8G2_SH1106_128X64_NONAME_F_HW_I2C oled(U8G2_R0, U8X8_PIN_NONE, PIN_SCL, PIN_SDA);
#endif
char faceMode = 'I';               // I idle, L listening, T talking (sent by the app)
uint32_t surprisedUntil = 0;       // wide eyes after an obstacle
bool screenReady = false;
uint32_t nextScreenCheck = 0, nextFrame = 0;
int nextRow = 8;                   // 8 = nothing left to send
const uint32_t FRAME_MS = 100;

uint8_t findScreen() {
  const uint8_t addresses[] = {0x3C, 0x3D};
  for (uint8_t a : addresses) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) return a;
  }
  return 0;
}

const char *faceLabel() {
  if (!tabletConnected) return "Connect me";
  if (surprisedUntil) return "Obstacle!";
  switch (current) {
    case M_FWD: return "Forward";
    case M_BACK: return "Back";
    case M_LEFT: return "Left";
    case M_RIGHT: return "Right";
    case M_FL: return "Forward left";
    case M_FR: return "Forward right";
    default: break;
  }
  if (faceMode == 'L') return "Listening";
  if (faceMode == 'T') return "Talking";
  return "Ready";
}

void drawFace(uint32_t now) {
  int w = 26, h = 32, dx = 0, dy = 0;
  if (!tabletConnected) h = 5;                                  // asleep
  else if (surprisedUntil) { w = 34; h = 38; }
  else {
    if (current == M_LEFT || current == M_FL) dx = 12;          // the car's left is the viewer's right
    if (current == M_RIGHT || current == M_FR) dx = -12;
    if (current == M_BACK) dy = 5;
    if (current == M_STOP && faceMode == 'L') { w = 30; h = 36; }
    if (current == M_STOP && faceMode == 'I') dx = (now / 2500 % 4 == 1) ? 6 : (now / 2500 % 4 == 3) ? -6 : 0;
    if (faceMode != 'L' && now % 4000 < 150) h = 4;             // blink
  }
  oled.clearBuffer();
  oled.setDrawColor(1);
  if (lightsOn) { oled.drawBox(0, 0, 128, 64); oled.setDrawColor(0); }
  const int radius = h > 20 ? 9 : 1, cy = 21 + dy;
  oled.drawRBox(38 + dx - w / 2, cy - h / 2, w, h, radius);
  oled.drawRBox(90 + dx - w / 2, cy - h / 2, w, h, radius);
  if (tabletConnected && faceMode == 'T') {
    int open = 3 + (int)(now / FRAME_MS % 3) * 4;
    oled.drawBox(56 + dx, 43 - open / 2, 16, open);
  }
  oled.setFont(u8g2_font_6x12_tr);
  oled.drawStr(0, 62, faceLabel());
  const char *link = tabletConnected ? "BT on" : "BT off";
  oled.drawStr(128 - 6 * (int)strlen(link), 62, link);
}

void setupScreen() {
  Wire.begin(PIN_SDA, PIN_SCL);
  Wire.setTimeOut(10);  // a loose wire must never hold up the car
}

// Called on every loop. Sends at most one eighth of the picture (about 4 ms),
// so a Stop command never waits for the screen.
void updateScreen() {
  uint32_t now = millis();
  if (surprisedUntil && (int32_t)(now - surprisedUntil) >= 0) surprisedUntil = 0;
  if (nextRow < 8) { oled.updateDisplayArea(0, nextRow++, 16, 1); return; }
  if ((int32_t)(now - nextScreenCheck) >= 0) {
    nextScreenCheck = now + 2000;
    uint8_t address = findScreen();
    // Starting the screen takes longer, so only do it while standing still.
    if (address && !screenReady && current == M_STOP) {
      oled.setI2CAddress(address * 2);
      oled.setBusClock(400000);
      oled.begin();
      screenReady = true;
    } else if (!address) screenReady = false;
  }
  if (screenReady && (int32_t)(now - nextFrame) >= 0) {
    nextFrame = now + FRAME_MS;
    drawFace(now);
    nextRow = 0;
  }
}

// ---------------- Command parser ----------------
bool parseMove(const String &w, Move &m) {
  if (w == "F") m = M_FWD;
  else if (w == "B") m = M_BACK;
  else if (w == "L") m = M_LEFT;
  else if (w == "R") m = M_RIGHT;
  else if (w == "FL") m = M_FL;
  else if (w == "FR") m = M_FR;
  else return false;
  return true;
}

void handleCommand(String cmd) {
  cmd.trim();
  cmd.toUpperCase();
  if (cmd.length() == 0) return;

  int sp = cmd.indexOf(' ');
  String word = sp < 0 ? cmd : cmd.substring(0, sp);
  String arg = sp < 0 ? "" : cmd.substring(sp + 1);
  arg.trim();
  long n = arg.length() ? arg.toInt() : -1;

  lastCommandAt = millis();
  if (word == "HB") { heartbeatSeen = true; return; }
  if (word == "FACE") { if (arg.length()) faceMode = arg[0]; return; }

  Move m;
  if (parseMove(word, m)) {
    if (n > 0) {
      uint32_t ms = (uint32_t)constrain(n, 50L, 10000L);
      bool idle = (current == M_STOP && qCount == 0) || moveEndsAt == 0;
      if (moveEndsAt == 0) applyMove(M_STOP);  // a timed move replaces a free-running one
      enqueue(m, ms);
      if (idle) { Step st; if (popStep(st)) startStep(st); }
      notify("OK " + word + " " + String(ms));
    } else {
      clearQueue();
      startStep({m, 0});
      notify("OK " + word);
    }
    return;
  }

  if (word == "S" || word == "STOP") { stopAll(); notify("OK S"); }
  else if (word == "V") {
    if (n < 0) { notify("ERR V needs 0-100"); return; }
    speedPercent = constrain((int)n, 0, 100);
    if (current != M_STOP) applyMove(current);  // re-apply at the new speed
    notify("OK V " + String(speedPercent));
  }
  else if (word == "H") { horn(n > 0 ? constrain(n, 50L, 3000L) : 300); notify("OK H"); }
  else if (word == "LED") {
    lightsOn = (n != 0);
    if (PIN_LIGHTS >= 0) digitalWrite(PIN_LIGHTS, lightsOn ? HIGH : LOW);
    notify(String("OK LED ") + (lightsOn ? "1" : "0"));
  }
  else if (word == "OBS") { obstacleStop = (n != 0); notify(String("OK OBS ") + (obstacleStop ? "1" : "0")); }
  else if (word == "DANCE") {
    stopAll();
    const Step routine[] = {{M_LEFT, 400}, {M_RIGHT, 400}, {M_LEFT, 400}, {M_RIGHT, 400},
                            {M_FWD, 300}, {M_BACK, 300}, {M_RIGHT, 1200}};
    for (const Step &st : routine) enqueue(st.move, st.ms);
    Step st; if (popStep(st)) startStep(st);
    horn(150);
    notify("OK DANCE");
  }
  else if (word == "PING") notify("PONG");
  else notify("ERR UNKNOWN " + word);
}

// ---------------- BLE setup ----------------
// Runs in the BLE task: copy only, no memory allocation while locked.
void queueIncoming(const String &v) {
  portENTER_CRITICAL(&rxMux);
  size_t n = v.length();
  if (rxLen + n + 1 <= sizeof(rxBuffer)) {
    memcpy(rxBuffer + rxLen, v.c_str(), n);
    rxLen += n;
    rxBuffer[rxLen++] = '\n';
  }
  portEXIT_CRITICAL(&rxMux);
}

#if NEW_BLE_API
static const BLEUUID SVC_UUID(NUS_SERVICE);
static const BLEUUID RX_UUID(NUS_RX);
static const BLEUUID TX_UUID(NUS_TX);

void setupBle() {
  BLE.begin(BLE_NAME);
  server = BLE.createServer();
  server.onConnect([](BLEServer &, const BLEConnInfo &) { tabletConnected = true; });
  server.onDisconnect([](BLEServer &, const BLEConnInfo &, uint8_t) { tabletConnected = false; });
  server.advertiseOnDisconnect(true);
  BLEService svc = server.createService(SVC_UUID);
  txChar = svc.createCharacteristic(TX_UUID, BLEProperty::Notify, BLEPermission::None);
  BLECharacteristic rx = svc.createCharacteristic(
      RX_UUID, BLEProperty::Write | BLEProperty::WriteNR, BLEPermission::WriteOpen);
  rx.onWrite([](BLECharacteristic &c, const BLEConnInfo &) { queueIncoming(c.getStringValue()); });
  server.start();
  BLE.getAdvertising().addServiceUUID(SVC_UUID);
  BLE.startAdvertising();
}
void restartAdvertising() { BLE.startAdvertising(); }

#else
class ServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer *) override { tabletConnected = true; }
  void onDisconnect(BLEServer *) override { tabletConnected = false; }
};

class RxCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) override {
    queueIncoming(String(c->getValue().c_str()));  // std::string on 2.x, String on 3.x
  }
};

void setupBle() {
  BLEDevice::init(BLE_NAME);
  server = BLEDevice::createServer();
  server->setCallbacks(new ServerCallbacks());
  BLEService *svc = server->createService(NUS_SERVICE);
  txChar = svc->createCharacteristic(NUS_TX, BLECharacteristic::PROPERTY_NOTIFY);
  txChar->addDescriptor(new BLE2902());
  BLECharacteristic *rx = svc->createCharacteristic(
      NUS_RX, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  rx->setCallbacks(new RxCallbacks());
  svc->start();
  BLEAdvertising *adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(NUS_SERVICE);
  adv->setScanResponse(true);
  BLEDevice::startAdvertising();
}
void restartAdvertising() { BLEDevice::startAdvertising(); }
#endif

// ---------------- Arduino entry points ----------------
void setup() {
  Serial.begin(115200);
  // Direction pins LOW first, so the car can't move at power-on.
  const int motorPins[] = {PIN_IN1, PIN_IN2, PIN_IN3, PIN_IN4};
  for (int p : motorPins) { pinMode(p, OUTPUT); digitalWrite(p, LOW); }
  const int speedPins[] = {PIN_ENA, PIN_ENB};
  for (int p : speedPins) { analogWrite(p, 0); analogWriteFrequency(p, PWM_HZ); }
  int outs[] = {PIN_TRIG, PIN_BUZZER, PIN_STATUS_LED};
  for (int p : outs) { pinMode(p, OUTPUT); digitalWrite(p, LOW); }
  if (PIN_LIGHTS >= 0) { pinMode(PIN_LIGHTS, OUTPUT); digitalWrite(PIN_LIGHTS, LOW); }
  digitalWrite(PIN_STATUS_LED, !STATUS_LED_ON);
  pinMode(PIN_ECHO, INPUT_PULLDOWN);  // reads "nothing seen" if no sensor is fitted
  stopAll();
  setupScreen();
  setupBle();
  LOG("AI Voice Car ready. Advertising as " + String(BLE_NAME));
}

void loop() {
  uint32_t now = millis();

  // 1. Commands from the tablet
  static char incoming[sizeof(rxBuffer) + 1];
  portENTER_CRITICAL(&rxMux);
  size_t got = rxLen;
  memcpy(incoming, rxBuffer, got);
  rxLen = 0;
  portEXIT_CRITICAL(&rxMux);
  if (got) {
    incoming[got] = 0;
    String pending(incoming);
    pending.replace(';', '\n');
    int start = 0;
    while (start < (int)pending.length()) {
      int nl = pending.indexOf('\n', start);
      if (nl < 0) nl = pending.length();
      handleCommand(pending.substring(start, nl));
      start = nl + 1;
    }
  }

  // Serial monitor can drive it too (handy for bench tests)
  while (Serial.available()) {
    static String line;
    char ch = Serial.read();
    if (ch == '\n' || ch == '\r') { if (line.length()) handleCommand(line); line = ""; }
    else line += ch;
  }
  now = millis();

  // 2. Timed moves and the queue
  if (moveEndsAt && (int32_t)(now - moveEndsAt) >= 0) {
    Step st;
    if (popStep(st)) startStep(st);
    else { applyMove(M_STOP); moveEndsAt = 0; notify("DONE"); }
  }

  // 3. Obstacle check (~16 times a second)
  if (now - lastPing >= 60) {
    lastPing = now;
    lastDistance = readDistanceCm();
    closeReadings = (lastDistance > 0 && lastDistance < stopDistanceCm) ? closeReadings + 1 : 0;
    if (obstacleStop && goingForward() && closeReadings >= 2) {
      stopAll();
      horn(200);
      surprisedUntil = millis() + 1500;
      notify("OBSTACLE " + String(lastDistance));
    }
  }

  // 4. Horn off
  if (hornEndsAt && (int32_t)(now - hornEndsAt) >= 0) { digitalWrite(PIN_BUZZER, LOW); hornEndsAt = 0; }

  // 5. Tablet went quiet during an open-ended move (app closed, browser frozen)
  if (heartbeatSeen && current != M_STOP && moveEndsAt == 0 &&
      millis() - lastCommandAt > HEARTBEAT_TIMEOUT_MS) {
    stopAll();
    notify("TIMEOUT");
  }

  // 6. Connection handling: stop the car if the tablet drops
  if (tabletConnected && !wasConnected) {
    wasConnected = true;
    digitalWrite(PIN_STATUS_LED, STATUS_LED_ON);
    LOG("Tablet connected");
  }
  if (!tabletConnected && wasConnected) {
    wasConnected = false;
    heartbeatSeen = false;
    faceMode = 'I';
    stopAll();
    digitalWrite(PIN_STATUS_LED, !STATUS_LED_ON);
    LOG("Tablet disconnected - stopped, advertising again");
    delay(300);
    restartAdvertising();
  }

  // 7. Status for the app
  // Sent at once when the movement changes, so the car on the tablet's screen keeps up.
  static Move reported = M_STOP;
  if (tabletConnected && (current != reported || now - lastStat >= 500)) {
    lastStat = now;
    reported = current;
    notify("STAT " + String(MOVE_NAMES[current]) + " " + String(speedPercent) + " " + String(lastDistance));
  }

  // 8. Face
  updateScreen();
}
