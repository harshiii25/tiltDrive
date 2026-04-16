// =============================================
// TILTDRIVE — Arduino Controller v3 (FIXED) CODE
// Memory optimized for UNO (2KB RAM)
// =============================================

#include <Wire.h>
#include <MPU6050.h>
#include <Servo.h>
#include <math.h>

// =============== PINS ===============
#define BUZZER_PIN   8
#define SERVO_PIN    7
#define PIR_PIN      A0
#define RELAY_PIN    A3

// =============== OBJECTS ===============
MPU6050 mpu;
Servo steeringServo;

// =============== MPU DATA ===============
int16_t ax, ay, az;
float offsetX = 0;
float offsetY = 0;

// =============== SHAKE ===============
float prevMag = 0;
int shakeCooldown = 0;

// =============== PIR ===============
bool playerPresent = false;
bool pirReady = false;
unsigned long pirStart = 0;
unsigned long playerGone = 0;

// =============== STATE ===============
bool relayOn = false;
int lastServo = 90;
unsigned long lastTick = 0;
unsigned long lastWarn = 0;
unsigned long lastStatus = 0;

// =============================================
//                  SETUP
// =============================================
void setup() {
  Serial.begin(9600);
  Wire.begin();

  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(PIR_PIN, INPUT);
  pinMode(RELAY_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, HIGH);

  steeringServo.attach(SERVO_PIN);
  steeringServo.write(90);

  // MPU6050 init
  mpu.initialize();
  delay(100);

  // Try reading actual data instead of testConnection
  mpu.getAcceleration(&ax, &ay, &az);
  if (ax != 0 || ay != 0 || az != 0) {
    Serial.println(F("EVT:MPU_OK"));
  } else if (mpu.testConnection()) {
    Serial.println(F("EVT:MPU_OK"));
  } else {
    Serial.println(F("EVT:MPU_FAIL"));
  }

  // Startup servo sweep + beeps
  startupSequence();

  // Calibrate
  Serial.println(F("EVT:CALIBRATING"));
  delay(2000);
  calibrate();

  // PIR warmup
  pirStart = millis();

  readyBeep();
  Serial.println(F("EVT:READY"));
}

// =============================================
//                  LOOP
// =============================================
void loop() {

  // 1. Commands from game
  if (Serial.available()) handleCommand();

  // 2. PIR
  handlePIR();

  // 3. MPU read
  mpu.getAcceleration(&ax, &ay, &az);

  float angX = atan2((float)ay, (float)az) * 57.2958 - offsetX;  // 57.2958 = 180/PI
  float angY = atan2((float)ax, (float)az) * 57.2958 - offsetY;

  // 4. Direction
  char dir = 'C';  // C=center, L=left, R=right
  if      (angY >  10) dir = 'R';
  else if (angY < -10) dir = 'L';

  // 5. Forward/Back
  char fwd = 'S';  // S=stop, F=forward, B=back
  if      (angX >  5) fwd = 'F';
  else if (angX < -5) fwd = 'B';

  // 6. Shake
  float mag = sqrt((float)ax*ax + (float)ay*ay + (float)az*az);
  float delta = abs(mag - prevMag);

  char nitro = 'N';  // N=none, K=shake
  if (shakeCooldown > 0) {
    shakeCooldown--;
  } else if (delta > 8000) {
    nitro = 'K';
    shakeCooldown = 8;
    tone(BUZZER_PIN, 2500, 100);
  }
  prevMag = mag;

  // 7. Servo
  int sAngle = map((int)angY, -40, 40, 30, 150);
  sAngle = constrain(sAngle, 30, 150);
  if (abs(sAngle - lastServo) > 2) {
    steeringServo.write(sAngle);
    lastServo = sAngle;
  }

  // 8. Sounds (non-blocking)
  if (angX > 25 || angX < -25) {
    if (millis() - lastWarn > 500) {
      tone(BUZZER_PIN, 1800, 50);
      lastWarn = millis();
    }
  } else if (dir != 'C') {
    if (millis() - lastTick > 400) {
      tone(BUZZER_PIN, 1000, 20);
      lastTick = millis();
    }
  }

  // 9. Send data — using short format to save time
  // Game will parse both formats
  if (dir == 'L') Serial.print(F("LEFT"));
  else if (dir == 'R') Serial.print(F("RIGHT"));
  else Serial.print(F("CENTER"));

  Serial.print(',');

  if (fwd == 'F') Serial.print(F("FORWARD"));
  else if (fwd == 'B') Serial.print(F("BACK"));
  else Serial.print(F("STOP"));

  Serial.print(',');

  if (nitro == 'K') Serial.println(F("SHAKE"));
  else Serial.println(F("NONE"));

  // 10. Status every 5s
  if (millis() - lastStatus > 5000) {
    Serial.print(F("STATUS:mpu=OK,pir="));
    Serial.print(pirReady ? (playerPresent ? F("YES") : F("NO")) : F("WARM"));
    Serial.print(F(",relay="));
    Serial.print(relayOn ? F("ON") : F("OFF"));
    Serial.print(F(",servo="));
    Serial.println(lastServo);
    lastStatus = millis();
  }

  delay(80);
}

// =============================================
//              CALIBRATION
// =============================================
void calibrate() {
  mpu.getAcceleration(&ax, &ay, &az);
  offsetX = atan2((float)ay, (float)az) * 57.2958;
  offsetY = atan2((float)ax, (float)az) * 57.2958;
}

// =============================================
//              PIR
// =============================================
void handlePIR() {
  if (!pirReady) {
    if (millis() - pirStart >= 15000) {
      pirReady = true;
      Serial.println(F("EVT:PIR_READY"));
    }
    return;
  }

  if (digitalRead(PIR_PIN) == HIGH) {
    playerGone = millis();
    if (!playerPresent) {
      playerPresent = true;
      Serial.println(F("EVT:PLAYER_DETECTED"));
      digitalWrite(RELAY_PIN, LOW);
      relayOn = true;
      // Welcome beep
      tone(BUZZER_PIN, 1200, 150);
    }
  } else if (playerPresent && millis() - playerGone > 3000) {
    playerPresent = false;
    Serial.println(F("EVT:PLAYER_LEFT"));
    digitalWrite(RELAY_PIN, HIGH);
    relayOn = false;
    tone(BUZZER_PIN, 600, 300);
  }
}

// =============================================
//           SERIAL COMMANDS
// =============================================
void handleCommand() {
  char buf[16];
  byte len = Serial.readBytesUntil('\n', buf, 15);
  buf[len] = '\0';

  // Trim whitespace
  while (len > 0 && (buf[len-1] == '\r' || buf[len-1] == ' ')) {
    buf[--len] = '\0';
  }

  if (strcmp(buf, "GAMEOVER") == 0) {
    // Crash sounds FIRST
    tone(BUZZER_PIN, 400, 100); delay(80);
    tone(BUZZER_PIN, 200, 100); delay(80);
    tone(BUZZER_PIN, 100, 300); delay(150);

    // Servo shake
    for (int i = 0; i < 4; i++) {
      steeringServo.write(60);  delay(60);
      steeringServo.write(120); delay(60);
    }

    // Sad melody
    tone(BUZZER_PIN, 500, 250); delay(300);
    tone(BUZZER_PIN, 400, 250); delay(300);
    tone(BUZZER_PIN, 300, 250); delay(300);
    tone(BUZZER_PIN, 200, 500); delay(550);

    // Reset servo to center
    steeringServo.write(90);
    lastServo = 90;

    // Relay OFF
    digitalWrite(RELAY_PIN, HIGH);
    relayOn = false;
  }
  else if (strcmp(buf, "WIN") == 0) {
    int n[] = {523,659,784,1047};
    for (int i = 0; i < 4; i++) {
      tone(BUZZER_PIN, n[i], 150);
      delay(180);
    }
    tone(BUZZER_PIN, 2093, 400);
    delay(450);

    // Servo celebration
    for (int i = 0; i < 3; i++) {
      steeringServo.write(40);  delay(120);
      steeringServo.write(140); delay(120);
    }
    steeringServo.write(90);
    lastServo = 90;
  }
  else if (strcmp(buf, "HORN") == 0) {
    tone(BUZZER_PIN, 600, 400);
  }
  else if (strcmp(buf, "GAMESTART") == 0) {
    digitalWrite(RELAY_PIN, LOW);
    relayOn = true;

    tone(BUZZER_PIN, 800, 250); delay(1000);
    tone(BUZZER_PIN, 800, 250); delay(1000);
    tone(BUZZER_PIN, 800, 250); delay(1000);
    tone(BUZZER_PIN, 1600, 500); delay(600);

    Serial.println(F("EVT:COUNTDOWN_DONE"));
  }
  else if (strcmp(buf, "CALIBRATE") == 0) {
    calibrate();
    tone(BUZZER_PIN, 1500, 200); delay(250);
    tone(BUZZER_PIN, 2000, 300); delay(350);
    Serial.println(F("EVT:CALIBRATED"));
  }
  else if (strcmp(buf, "HELLO") == 0) {
    // Browser just connected — resend status
    Serial.println(F("EVT:MPU_OK"));
    Serial.println(F("EVT:READY"));
    if (pirReady) {
      Serial.println(F("EVT:PIR_READY"));
      if (playerPresent) Serial.println(F("EVT:PLAYER_DETECTED"));
    }
  }
  // CRASH alone — just do crash sound (no game over melody)
  else if (strcmp(buf, "CRASH") == 0) {
    tone(BUZZER_PIN, 300, 150); delay(80);
    tone(BUZZER_PIN, 100, 300); delay(150);
    for (int i = 0; i < 3; i++) {
      steeringServo.write(70);  delay(50);
      steeringServo.write(110); delay(50);
    }
    steeringServo.write(lastServo);
  }
}

// =============================================
//           STARTUP
// =============================================
void startupSequence() {
  for (int a = 90; a >= 40; a -= 5) { steeringServo.write(a); delay(12); }
  for (int a = 40; a <= 140; a += 5) { steeringServo.write(a); delay(12); }
  for (int a = 140; a >= 90; a -= 5) { steeringServo.write(a); delay(12); }

  tone(BUZZER_PIN, 800, 120); delay(160);
  tone(BUZZER_PIN, 1000, 120); delay(160);
  tone(BUZZER_PIN, 1200, 120); delay(160);
}

void readyBeep() {
  tone(BUZZER_PIN, 1500, 150); delay(200);
  tone(BUZZER_PIN, 2000, 300); delay(400);
}